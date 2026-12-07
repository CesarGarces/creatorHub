import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundException } from "@nestjs/common";

const prisma = vi.hoisted(() => ({
  heldImage: {
    create: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    deleteMany: vi.fn(),
  },
  generatedImage: { create: vi.fn(), findFirst: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("@creator-hub/database", () => ({ prisma }));
vi.mock("@creator-hub/storage", () => ({ StorageService: class {} }));

import { HoldService } from "../hold.service";
import { HoldSweeperService } from "../hold-sweeper.service";

const WF = "wf-0123456789";
const NOW = new Date("2026-12-07T10:00:00.000Z");

function held(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    userId: "u1",
    toolId: "thumbnail-generator",
    workflowId: WF,
    parentId: null as string | null,
    bucket: "bucket",
    key: `holds/u1/${WF}/${id}.png`,
    mimeType: "image/png",
    prompt: `prompt ${id}`,
    negativePrompt: null,
    provider: "siliconflow",
    model: "FLUX.1-Kontext-max",
    providerId: "p1",
    isProModel: true,
    width: 1280,
    height: 720,
    credits: 15,
    metadata: null as Record<string, unknown> | null,
    createdAt: NOW,
    expiresAt: new Date(NOW.getTime() + 3_600_000),
    ...overrides,
  };
}

function setup() {
  const storage = {
    copy: vi.fn(async (bucket: string, _src: string, key: string) => ({
      bucket,
      key,
    })),
    delete: vi.fn(async () => undefined),
    listObjects: vi.fn(async () => [] as Array<{ key: string }>),
    getDefaultBucket: vi.fn(() => "bucket"),
    getProvider: vi.fn(() => "r2"),
    getPresignedDownloadUrl: vi.fn(async () => "https://r2/asset-signed"),
  };
  return { service: new HoldService(storage as any), storage };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  prisma.$transaction.mockImplementation(async (ops: unknown[]) =>
    Promise.all(ops as Promise<unknown>[]),
  );
  prisma.heldImage.deleteMany.mockResolvedValue({ count: 0 });
  prisma.generatedImage.create.mockImplementation(async ({ data }) => ({
    id: "asset-new",
    ...data,
  }));
});
afterEach(() => {
  delete process.env.THUMBNAIL_HOLD_TTL_HOURS;
  delete process.env.THUMBNAIL_HOLD_SWEEP_MINUTES;
  vi.restoreAllMocks();
});

describe("HoldService keys and TTL", () => {
  it("keeps held images under holds/<user>/<workflow>/", () => {
    const { service } = setup();
    expect(service.holdKey("u1", WF, "png")).toMatch(
      new RegExp(`^holds/u1/${WF}/\\d+-[0-9a-f]{8}\\.png$`),
    );
    expect(service.assetKey("u1", "jpg")).toMatch(/^u1\/\d+-thumbnail\.jpg$/);
  });

  it("expires abandoned holds after the configured hours (24h default)", () => {
    const { service } = setup();
    expect(service.ttlMs()).toBe(24 * 3_600_000);
    process.env.THUMBNAIL_HOLD_TTL_HOURS = "2";
    expect(service.ttlMs()).toBe(2 * 3_600_000);
    process.env.THUMBNAIL_HOLD_TTL_HOURS = "nope";
    expect(service.ttlMs()).toBe(24 * 3_600_000);
  });

  it("creates held rows with an expiry", async () => {
    const { service } = setup();
    vi.useFakeTimers({ now: NOW });
    prisma.heldImage.create.mockImplementation(async ({ data }) => data);
    const row = await service.create({
      userId: "u1",
      workflowId: WF,
      parentId: "held-0",
      bucket: "bucket",
      key: "holds/u1/x.png",
      mimeType: "image/png",
      prompt: "p",
      provider: "siliconflow",
      model: "m",
      isProModel: false,
      width: 1280,
      height: 720,
      credits: 2,
    });
    vi.useRealTimers();
    expect(row).toMatchObject({
      toolId: "thumbnail-generator",
      parentId: "held-0",
      expiresAt: new Date(NOW.getTime() + 24 * 3_600_000),
    });
  });

  it("only finds live holds of the user", async () => {
    const { service } = setup();
    prisma.heldImage.findFirst.mockResolvedValue(null);
    await service.findActive("u1", "held-1");
    expect(prisma.heldImage.findFirst).toHaveBeenCalledWith({
      where: {
        id: "held-1",
        userId: "u1",
        expiresAt: { gt: expect.any(Date) },
      },
    });
  });
});

describe("HoldService.save ('Save asset')", () => {
  const root = held("h1");
  const child = held("h2", { parentId: "h1" });
  const chosen = held("h3", {
    parentId: "h2",
    metadata: { edit: { sourceKind: "variation" } },
  });
  const sibling = held("h4", { parentId: "h1" });

  beforeEach(() => {
    prisma.heldImage.findFirst.mockResolvedValue(chosen);
    prisma.heldImage.findMany.mockResolvedValue([root, child, chosen, sibling]);
  });

  it("promotes the chosen image to an asset and discards the rest", async () => {
    const { service, storage } = setup();
    storage.listObjects.mockResolvedValue([
      { key: `holds/u1/${WF}/references/ref.png` },
    ]);

    const result = await service.save("u1", "h3");

    // Server-side copy to a permanent key.
    expect(storage.copy).toHaveBeenCalledWith(
      "bucket",
      `holds/u1/${WF}/h3.png`,
      expect.stringMatching(/^u1\/\d+-thumbnail\.png$/),
    );
    const created = prisma.generatedImage.create.mock.calls[0]![0].data;
    expect(created).toMatchObject({
      userId: "u1",
      toolId: "thumbnail-generator",
      prompt: "prompt h3",
      credits: 15,
      isProModel: true,
      storageProvider: "r2",
      parentImageId: null,
      url: expect.stringMatching(/^bucket\/u1\/\d+-thumbnail\.png$/),
    });
    // Provenance: the chain of edits, oldest first.
    expect(created.metadata.lineage.map((l: any) => l.prompt)).toEqual([
      "prompt h1",
      "prompt h2",
      "prompt h3",
    ]);
    expect(created.metadata.hold).toMatchObject({
      workflowId: WF,
      heldImageId: "h3",
    });
    expect(created.metadata.edit).toEqual({ sourceKind: "variation" });

    // Whole session deleted: rows, held objects and the session prefix.
    expect(prisma.heldImage.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", workflowId: WF },
    });
    const deleted = storage.delete.mock.calls.map((c) => c[0]);
    expect(deleted).toEqual(
      expect.arrayContaining([
        `holds/u1/${WF}/h1.png`,
        `holds/u1/${WF}/h2.png`,
        `holds/u1/${WF}/h3.png`,
        `holds/u1/${WF}/h4.png`,
        `holds/u1/${WF}/references/ref.png`,
      ]),
    );
    expect(storage.listObjects).toHaveBeenCalledWith(
      `holds/u1/${WF}/`,
      "bucket",
    );

    expect(result).toEqual({
      asset: {
        id: "asset-new",
        url: "https://r2/asset-signed",
        prompt: "prompt h3",
        width: 1280,
        height: 720,
      },
      discarded: 3,
    });
  });

  it("can keep the rest of the session (discardOthers: false)", async () => {
    const { service, storage } = setup();
    const result = await service.save("u1", "h3", { discardOthers: false });
    expect(prisma.heldImage.deleteMany).toHaveBeenCalledWith({
      where: { id: "h3", userId: "u1" },
    });
    expect(storage.delete.mock.calls.map((c) => c[0])).toEqual([
      `holds/u1/${WF}/h3.png`,
    ]);
    expect(storage.listObjects).not.toHaveBeenCalled();
    expect(result.discarded).toBe(0);
  });

  it("links the asset to a saved-asset parent that still exists", async () => {
    const { service } = setup();
    prisma.heldImage.findFirst.mockResolvedValue(
      held("h3", { metadata: { parentAssetId: "asset-0" } }),
    );
    prisma.generatedImage.findFirst.mockResolvedValue({ id: "asset-0" });
    await service.save("u1", "h3");
    expect(prisma.generatedImage.findFirst).toHaveBeenCalledWith({
      where: { id: "asset-0", userId: "u1" },
      select: { id: true },
    });
    expect(
      prisma.generatedImage.create.mock.calls[0]![0].data.parentImageId,
    ).toBe("asset-0");
  });

  it("404s when the held image expired or was discarded", async () => {
    const { service, storage } = setup();
    prisma.heldImage.findFirst.mockResolvedValue(null);
    await expect(service.save("u1", "gone")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(storage.copy).not.toHaveBeenCalled();
  });

  it("removes the permanent copy and keeps the hold if the DB write fails", async () => {
    const { service, storage } = setup();
    prisma.$transaction.mockRejectedValue(new Error("db down"));
    await expect(service.save("u1", "h3")).rejects.toThrow("db down");
    const deleted = storage.delete.mock.calls.map((c) => c[0]);
    expect(deleted).toHaveLength(1);
    expect(deleted[0]).toMatch(/^u1\/\d+-thumbnail\.png$/);
  });
});

describe("HoldService.discardWorkflow ('Leave anyway')", () => {
  it("deletes the session's rows, objects and prefix", async () => {
    const { service, storage } = setup();
    prisma.heldImage.findMany.mockResolvedValue([held("h1"), held("h2")]);
    storage.listObjects.mockResolvedValue([
      { key: `holds/u1/${WF}/references/ref.png` },
    ]);

    expect(await service.discardWorkflow("u1", WF)).toEqual({ discarded: 2 });
    expect(prisma.heldImage.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", id: { in: ["h1", "h2"] } },
    });
    expect(storage.delete.mock.calls.map((c) => c[0])).toEqual([
      `holds/u1/${WF}/h1.png`,
      `holds/u1/${WF}/h2.png`,
      `holds/u1/${WF}/references/ref.png`,
    ]);
  });

  it("is idempotent and still clears reference uploads", async () => {
    const { service, storage } = setup();
    prisma.heldImage.findMany.mockResolvedValue([]);
    storage.listObjects.mockResolvedValue([{ key: `holds/u1/${WF}/r.png` }]);
    expect(await service.discardWorkflow("u1", WF)).toEqual({ discarded: 0 });
    expect(prisma.heldImage.deleteMany).not.toHaveBeenCalled();
    expect(storage.delete).toHaveBeenCalledWith(
      `holds/u1/${WF}/r.png`,
      "bucket",
    );
  });

  it("doesn't fail when storage deletions fail (rows are gone)", async () => {
    const { service, storage } = setup();
    prisma.heldImage.findMany.mockResolvedValue([held("h1")]);
    storage.delete.mockRejectedValue(new Error("timeout"));
    storage.listObjects.mockRejectedValue(new Error("timeout"));
    await expect(service.discardWorkflow("u1", WF)).resolves.toEqual({
      discarded: 1,
    });
  });
});

describe("HoldService.sweepExpired", () => {
  it("removes expired holds in batches and purges emptied sessions", async () => {
    const { service, storage } = setup();
    prisma.heldImage.findMany
      .mockResolvedValueOnce([held("h1"), held("h2")])
      .mockResolvedValueOnce([]);
    prisma.heldImage.count.mockResolvedValue(0);

    expect(await service.sweepExpired(NOW)).toBe(2);
    expect(prisma.heldImage.findMany.mock.calls[0]![0].where).toEqual({
      expiresAt: { lte: NOW },
    });
    expect(prisma.heldImage.count).toHaveBeenCalledTimes(1); // one session
    expect(storage.listObjects).toHaveBeenCalledWith(
      `holds/u1/${WF}/`,
      "bucket",
    );
  });

  it("keeps the prefix of sessions that still have live holds", async () => {
    const { service, storage } = setup();
    prisma.heldImage.findMany.mockResolvedValueOnce([held("h1")]);
    prisma.heldImage.count.mockResolvedValue(3);
    await service.sweepExpired(NOW);
    expect(storage.listObjects).not.toHaveBeenCalled();
  });
});

describe("HoldSweeperService", () => {
  it("runs on an interval (15 min default, env configurable, 0 disables)", () => {
    const sweeper = new HoldSweeperService({} as any);
    expect(sweeper.intervalMs()).toBe(15 * 60_000);
    process.env.THUMBNAIL_HOLD_SWEEP_MINUTES = "5";
    expect(sweeper.intervalMs()).toBe(5 * 60_000);
    process.env.THUMBNAIL_HOLD_SWEEP_MINUTES = "0";
    expect(sweeper.intervalMs()).toBe(0);
  });

  it("schedules sweeps on init and stops them on destroy", async () => {
    vi.useFakeTimers();
    const holds = { sweepExpired: vi.fn(async () => 1) };
    const sweeper = new HoldSweeperService(holds as any);
    sweeper.onModuleInit();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(holds.sweepExpired).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(holds.sweepExpired).toHaveBeenCalledTimes(2);
    sweeper.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(holds.sweepExpired).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("never throws and skips overlapping runs", async () => {
    let release!: () => void;
    const holds = {
      sweepExpired: vi.fn(
        () => new Promise<number>((r) => (release = () => r(4))),
      ),
    };
    const sweeper = new HoldSweeperService(holds as any);
    const first = sweeper.sweep();
    expect(await sweeper.sweep()).toBe(0); // overlapping
    release();
    expect(await first).toBe(4);

    holds.sweepExpired.mockRejectedValueOnce(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sweeper.sweep()).toBe(0);
  });
});
