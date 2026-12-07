import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";

const prisma = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  provider: { findUnique: vi.fn() },
  modelMetadata: { findUnique: vi.fn() },
  generatedImage: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
}));
const resolveProviderSlug = vi.hoisted(() => vi.fn());
const fetchPublicImage = vi.hoisted(() => vi.fn());

vi.mock("@creator-hub/database", () => ({ prisma, resolveProviderSlug }));
vi.mock("@creator-hub/billing", () => ({ CreditService: class {} }));
vi.mock("@creator-hub/storage", () => ({ StorageService: class {} }));
vi.mock("@creator-hub/ai-engine", () => ({
  AIEngineService: class {},
  ProviderRegistry: class {},
}));
vi.mock("@nestjs/bullmq", () => ({
  InjectQueue: () => () => undefined,
}));
vi.mock("../use-cases/marketing-event.service", () => ({
  MarketingEventService: class {},
}));
vi.mock("../source-image", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPublicImage,
}));

import { ThumbnailService } from "../thumbnail.service";
import { HOLD_MAX_PER_WORKFLOW } from "@creator-hub/shared-types";

const PNG_DATA_URI = `data:image/png;base64,${Buffer.from("png-bytes").toString("base64")}`;

const KONTEXT = "black-forest-labs/FLUX.1-Kontext-max";
const TURBO = "Tongyi-MAI/Z-Image-Turbo";

function setup() {
  const queue = { add: vi.fn(async () => ({ id: "42" })), getJob: vi.fn() };
  const storage = {
    getDefaultBucket: vi.fn(() => "bucket"),
    uploadBuffer: vi.fn(async (bucket: string, key: string) => ({
      bucket,
      key,
    })),
    getPresignedDownloadUrl: vi.fn(),
  };
  const registry = {
    isRegistered: vi.fn(() => true),
    getFreeProviders: vi.fn(() => []),
    getAllProviders: vi.fn(() => []),
  };
  const holds = {
    findActive: vi.fn(async () => null as any),
    countInWorkflow: vi.fn(async () => 0),
    save: vi.fn(),
    discardWorkflow: vi.fn(),
  };
  const service = new ThumbnailService(
    {} as any,
    {} as any,
    storage as any,
    {} as any,
    registry as any,
    queue as any,
    holds as any,
  );
  return { service, queue, storage, registry, holds };
}

function givenModel(modelId: string, overrides: Record<string, unknown> = {}) {
  prisma.modelMetadata.findUnique.mockResolvedValue({
    isActive: true,
    displayName: modelId.split("/").pop(),
    taskType: "image-generation",
    supportsVision: modelId === KONTEXT,
    tags: modelId === KONTEXT ? ["image-editing"] : ["fast"],
    supportsImageToImage: null,
    supportsInpainting: null,
    ...overrides,
  });
}

const WORKFLOW = "wf-0123456789";
const base = { userId: "u1", prompt: "make the sky red", workflowId: WORKFLOW };

describe("ThumbnailService.generate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({
      id: "u1",
      plan: "PRO",
      currentCredits: 100,
    });
    resolveProviderSlug.mockResolvedValue("siliconflow");
    prisma.provider.findUnique.mockResolvedValue({
      id: "p1",
      slug: "siliconflow",
      isActive: true,
      tier: "FREE",
      costPerCredit: 10,
      model: KONTEXT,
    });
    givenModel(KONTEXT);
  });

  it("enqueues text-to-image jobs without a source, held in the session", async () => {
    const { service, queue } = setup();
    const result = await service.generate({ ...base, provider: TURBO });

    expect(result).toEqual({
      jobId: "42",
      workflowId: WORKFLOW,
      parentImageId: null,
      editMode: null,
    });
    const data = (queue.add.mock.calls[0] as any[])[1];
    expect(data.workflowId).toBe(WORKFLOW);
    expect(data.source).toBeUndefined();
    expect(data.parentHeldId).toBeNull();
    expect(data.parentAssetId).toBeNull();
    expect(data.strength).toBeUndefined();
  });

  it("creates a session id when the client sends none", async () => {
    const { service, queue, holds } = setup();
    const { workflowId: _omit, ...noWorkflow } = base;
    const result = await service.generate({ ...noWorkflow, provider: TURBO });
    expect(result.workflowId).toMatch(/^[0-9a-f-]{36}$/);
    expect((queue.add.mock.calls[0] as any[])[1].workflowId).toBe(
      result.workflowId,
    );
    expect(holds.countInWorkflow).not.toHaveBeenCalled();
  });

  it("rejects malformed session ids", async () => {
    const { service, queue } = setup();
    await expect(
      service.generate({ ...base, workflowId: "../../etc", provider: TURBO }),
    ).rejects.toThrow(/Invalid workflow id/);
    expect(queue.add).not.toHaveBeenCalled();
  });

  it("caps how many unsaved variations one session keeps", async () => {
    const { service, queue, holds } = setup();
    holds.countInWorkflow.mockResolvedValue(HOLD_MAX_PER_WORKFLOW);
    await expect(
      service.generate({ ...base, provider: TURBO }),
    ).rejects.toThrow(/unsaved variations/);
    expect(holds.countInWorkflow).toHaveBeenCalledWith("u1", WORKFLOW);
    expect(queue.add).not.toHaveBeenCalled();
  });

  it("edits a held variation of the session and links the result to it", async () => {
    const { service, queue, holds } = setup();
    holds.findActive.mockResolvedValue({
      id: "held-parent",
      bucket: "bucket",
      key: `holds/u1/${WORKFLOW}/parent.png`,
    });

    const result = await service.generate({
      ...base,
      provider: KONTEXT,
      parentImageId: "held-parent",
      strength: 0.9, // ignored: Kontext is an instruction editor
    });

    expect(holds.findActive).toHaveBeenCalledWith("u1", "held-parent");
    expect(prisma.generatedImage.findFirst).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      parentImageId: "held-parent",
      editMode: "instruction",
    });
    const data = (queue.add.mock.calls[0] as any[])[1];
    expect(data.source).toEqual({
      kind: "variation",
      ref: `bucket/holds/u1/${WORKFLOW}/parent.png`,
    });
    expect(data.parentHeldId).toBe("held-parent");
    expect(data.parentAssetId).toBeNull();
    expect(data.strength).toBeUndefined();
    expect(data.model).toBe(KONTEXT);
  });

  it("edits a saved asset of the user (not linked as a held parent)", async () => {
    const { service, queue } = setup();
    prisma.generatedImage.findFirst.mockResolvedValue({
      id: "asset-1",
      url: "bucket/u1/123-thumbnail.png",
    });

    const result = await service.generate({
      ...base,
      provider: KONTEXT,
      parentImageId: "asset-1",
    });

    expect(prisma.generatedImage.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "asset-1", userId: "u1" } }),
    );
    expect(result.parentImageId).toBe("asset-1");
    const data = (queue.add.mock.calls[0] as any[])[1];
    expect(data.parentHeldId).toBeNull();
    expect(data.parentAssetId).toBe("asset-1");
  });

  it("rejects a variation that isn't held by the user nor one of their assets", async () => {
    const { service, queue } = setup();
    prisma.generatedImage.findFirst.mockResolvedValue(null);
    await expect(
      service.generate({ ...base, provider: KONTEXT, parentImageId: "other" }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(queue.add).not.toHaveBeenCalled();
  });

  it("rejects image-to-image with a text-only model (clear code + message)", async () => {
    const { service, queue } = setup();
    givenModel(TURBO);

    const error = await service
      .generate({ ...base, provider: TURBO, parentImageId: "img-parent" })
      .catch((e) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.getResponse()).toMatchObject({
      code: "IMAGE_TO_IMAGE_UNSUPPORTED",
      message: expect.stringContaining("does not support image-to-image"),
    });
    expect(prisma.generatedImage.findFirst).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it("honors an admin override that disables editing", async () => {
    const { service } = setup();
    givenModel(KONTEXT, { supportsImageToImage: false });
    await expect(
      service.generate({
        ...base,
        provider: KONTEXT,
        sourceImageUrl: PNG_DATA_URI,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects when the runtime falls back to a provider that cannot edit", async () => {
    const { service, registry } = setup();
    registry.isRegistered.mockReturnValue(false);
    registry.getAllProviders.mockReturnValue([
      { name: "z-image-turbo" },
    ] as any);
    await expect(
      service.generate({ ...base, provider: KONTEXT, parentImageId: "p" }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("stores an uploaded reference and passes only its storage path", async () => {
    const { service, queue, storage } = setup();
    await service.generate({
      ...base,
      provider: KONTEXT,
      sourceImageUrl: PNG_DATA_URI,
    });

    // Temporary like the session: under its hold prefix.
    expect(storage.uploadBuffer).toHaveBeenCalledWith(
      "bucket",
      expect.stringMatching(
        new RegExp(`^holds/u1/${WORKFLOW}/references/\\d+-[\\w-]+\\.png$`),
      ),
      expect.any(Buffer),
      "image/png",
    );
    const data = (queue.add.mock.calls[0] as any[])[1];
    expect(data.source.kind).toBe("upload");
    expect(data.source.ref).toMatch(
      new RegExp(`^bucket/holds/u1/${WORKFLOW}/references/`),
    );
    expect(JSON.stringify(data)).not.toContain("base64");
    expect(data.parentHeldId).toBeNull();
  });

  it("accepts the legacy imageUrl field as a reference", async () => {
    const { service, queue } = setup();
    await service.generate({
      ...base,
      provider: KONTEXT,
      imageUrl: PNG_DATA_URI,
    });
    expect((queue.add.mock.calls[0] as any[])[1].source.kind).toBe("upload");
  });

  it("downloads URL references through the SSRF-safe fetcher", async () => {
    const { service, queue } = setup();
    fetchPublicImage.mockResolvedValue({
      buffer: Buffer.from("jpg"),
      mimeType: "image/jpeg",
    });
    await service.generate({
      ...base,
      provider: KONTEXT,
      sourceImageUrl: "https://example.com/face.jpg",
    });
    expect(fetchPublicImage).toHaveBeenCalledWith(
      "https://example.com/face.jpg",
    );
    const data = (queue.add.mock.calls[0] as any[])[1];
    expect(data.source).toMatchObject({ kind: "url" });
    expect(data.source.ref).toMatch(/\.jpg$/);
  });

  it("turns invalid reference images into 400s", async () => {
    const { service, queue } = setup();
    await expect(
      service.generate({
        ...base,
        provider: KONTEXT,
        sourceImageUrl: "data:image/svg+xml;base64,PHN2Zz4=",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(queue.add).not.toHaveBeenCalled();
  });

  it("refuses both a variation and a reference at once", async () => {
    const { service } = setup();
    await expect(
      service.generate({
        ...base,
        provider: KONTEXT,
        parentImageId: "p",
        sourceImageUrl: PNG_DATA_URI,
      }),
    ).rejects.toThrow(/not both/);
  });

  it("clamps strength for img2img models", async () => {
    const { service, queue } = setup();
    resolveProviderSlug.mockResolvedValue("stability-ai");
    prisma.provider.findUnique.mockResolvedValue({
      id: "p2",
      slug: "stability-ai",
      isActive: true,
      tier: "FREE",
      costPerCredit: 5,
      model: "stable-diffusion-3",
    });
    prisma.modelMetadata.findUnique.mockResolvedValue(null);

    const result = await service.generate({
      ...base,
      provider: "stability-ai",
      sourceImageUrl: PNG_DATA_URI,
      strength: 7,
    });
    expect(result.editMode).toBe("img2img");
    expect((queue.add.mock.calls[0] as any[])[1].strength).toBe(1);
  });

  it("still enforces plan and credit checks before touching the source", async () => {
    const { service } = setup();
    prisma.user.findUnique.mockResolvedValue({
      id: "u1",
      plan: "FREE",
      currentCredits: 100,
    });
    prisma.provider.findUnique.mockResolvedValue({
      id: "p1",
      slug: "siliconflow",
      isActive: true,
      tier: "PRO",
      costPerCredit: 10,
      model: KONTEXT,
    });
    await expect(
      service.generate({ ...base, provider: KONTEXT, parentImageId: "p" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.generatedImage.findFirst).not.toHaveBeenCalled();
  });
});

describe("ThumbnailService hold endpoints", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reports a finished job's held image with a fresh URL", async () => {
    const { service, queue, storage } = setup();
    storage.getPresignedDownloadUrl.mockResolvedValue("https://r2/signed");
    queue.getJob.mockResolvedValue({
      data: { userId: "u1" },
      getState: async () => "completed",
      returnvalue: {
        key: `holds/u1/${WORKFLOW}/a.png`,
        bucket: "bucket",
        imageId: "held-1",
        parentImageId: "held-0",
        workflowId: WORKFLOW,
        held: true,
      },
    });

    expect(await service.getJobStatus("42", "u1")).toEqual({
      status: "completed",
      failedReason: undefined,
      result: {
        imageId: "held-1",
        url: "https://r2/signed",
        parentImageId: "held-0",
        workflowId: WORKFLOW,
        held: true,
      },
    });
  });

  it("hides other users' jobs", async () => {
    const { service, queue } = setup();
    queue.getJob.mockResolvedValue({ data: { userId: "someone" } });
    expect(await service.getJobStatus("42", "u1")).toEqual({
      status: "not_found",
    });
  });

  it("delegates save and discard to the hold, validating the session id", async () => {
    const { service, holds } = setup();
    holds.save.mockResolvedValue({ asset: { id: "a1" }, discarded: 2 });
    holds.discardWorkflow.mockResolvedValue({ discarded: 3 });

    await expect(service.saveHeldImage("u1", "held-1")).resolves.toEqual({
      asset: { id: "a1" },
      discarded: 2,
    });
    expect(holds.save).toHaveBeenCalledWith("u1", "held-1", {});
    await expect(service.discardWorkflow("u1", WORKFLOW)).resolves.toEqual({
      discarded: 3,
    });
    await expect(service.discardWorkflow("u1", "bad id!")).rejects.toThrow(
      /Invalid workflow id/,
    );
  });
});
