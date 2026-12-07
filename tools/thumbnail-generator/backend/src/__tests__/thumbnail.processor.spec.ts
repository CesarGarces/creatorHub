import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  modelMetadata: { findUnique: vi.fn() },
  provider: { findUnique: vi.fn() },
  generatedImage: { findFirst: vi.fn(), create: vi.fn() },
}));
const loadImageInput = vi.hoisted(() => vi.fn());

vi.mock("@creator-hub/database", () => ({ prisma }));
vi.mock("@creator-hub/billing", () => ({ CreditService: class {} }));
vi.mock("@creator-hub/storage", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  StorageService: class {},
}));
vi.mock("@creator-hub/analytics", () => ({ PlatformUsageLogger: class {} }));
vi.mock("@creator-hub/domain-events", () => ({
  DOMAIN_EVENT_PUBLISHER: "DOMAIN_EVENT_PUBLISHER",
}));
vi.mock("@creator-hub/ai-engine", () => ({
  AIEngineService: class {},
  loadImageInput,
}));
vi.mock("@nestjs/bullmq", () => ({
  Processor: () => () => undefined,
  OnWorkerEvent: () => () => undefined,
  WorkerHost: class {},
}));

import {
  ThumbnailProcessor,
  type ThumbnailJobData,
} from "../thumbnail.processor";

const RESULT_PNG = `data:image/png;base64,${Buffer.from("out").toString("base64")}`;

function setup() {
  const aiEngine = {
    generateImage: vi.fn(async () => ({
      provider: "siliconflow",
      model: "FLUX.1-Kontext-max",
      output: { type: "image", url: RESULT_PNG },
    })),
  };
  const credits = { deduct: vi.fn(async () => undefined) };
  const storage = {
    getDefaultBucket: vi.fn(() => "bucket"),
    getProvider: vi.fn(() => "r2"),
    uploadBuffer: vi.fn(async (bucket: string, key: string) => ({
      bucket,
      key,
    })),
    getPresignedDownloadUrl: vi.fn(async () => "https://r2/presigned"),
  };
  const usage = { logUsage: vi.fn(async () => undefined) };
  const events = { publish: vi.fn(async () => undefined) };
  const holds = {
    holdKey: vi.fn(
      (userId: string, workflowId: string, ext: string) =>
        `holds/${userId}/${workflowId}/held.${ext}`,
    ),
    create: vi.fn(async (data: Record<string, unknown>) => ({
      id: "held-new",
      ...data,
    })),
  };
  const processor = new ThumbnailProcessor(
    aiEngine as any,
    credits as any,
    storage as any,
    usage as any,
    events as any,
    holds as any,
  );
  return { processor, aiEngine, credits, storage, events, holds };
}

const job = (data: Partial<ThumbnailJobData>) =>
  ({
    id: "42",
    data: {
      userId: "u1",
      prompt: "red sky",
      provider: "siliconflow",
      model: "black-forest-labs/FLUX.1-Kontext-max",
      width: 1280,
      height: 720,
      creditCost: 10,
      workflowId: "wf-0123456789",
      ...data,
    },
  }) as any;

describe("ThumbnailProcessor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prisma.modelMetadata.findUnique.mockResolvedValue({ isActive: true });
    prisma.provider.findUnique.mockResolvedValue({ isActive: true });
    prisma.generatedImage.create.mockImplementation(async ({ data }) => ({
      id: "img-new",
      ...data,
    }));
    loadImageInput.mockResolvedValue({
      dataUri: "data:image/png;base64,U09VUkNF",
    });
  });

  it("holds the result (temporary key + HeldImage), never an asset", async () => {
    const { processor, storage, holds, credits } = setup();

    const result = await processor.process(job({}));

    expect(storage.uploadBuffer).toHaveBeenCalledWith(
      "bucket",
      "holds/u1/wf-0123456789/held.png",
      expect.any(Buffer),
      "image/png",
    );
    expect(holds.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        workflowId: "wf-0123456789",
        parentId: null,
        key: "holds/u1/wf-0123456789/held.png",
        mimeType: "image/png",
        credits: 10,
        metadata: null,
      }),
    );
    expect(prisma.generatedImage.create).not.toHaveBeenCalled();
    // The generation is still charged when it happens.
    expect(credits.deduct).toHaveBeenCalledWith(
      "u1",
      10,
      "thumbnail-generator",
      expect.stringMatching(/^Generated thumbnail/),
    );
    expect(result).toEqual({
      userId: "u1",
      key: "holds/u1/wf-0123456789/held.png",
      bucket: "bucket",
      imageId: "held-new",
      parentImageId: null,
      workflowId: "wf-0123456789",
      held: true,
    });
  });

  it("edits a held variation: loads it from storage and links the result", async () => {
    const { processor, aiEngine, storage, credits, holds } = setup();

    const result = await processor.process(
      job({
        source: {
          kind: "variation",
          ref: "bucket/holds/u1/wf-0123456789/parent.png",
        },
        parentHeldId: "held-parent",
        editMode: "instruction",
      }),
    );

    expect(storage.getPresignedDownloadUrl).toHaveBeenCalledWith(
      "bucket",
      "holds/u1/wf-0123456789/parent.png",
      600,
    );
    expect(loadImageInput).toHaveBeenCalledWith("https://r2/presigned");
    expect(aiEngine.generateImage).toHaveBeenCalledWith(
      "red sky",
      expect.objectContaining({
        imageUrl: "data:image/png;base64,U09VUkNF",
        model: "black-forest-labs/FLUX.1-Kontext-max",
      }),
    );
    const created = holds.create.mock.calls[0]![0] as Record<string, any>;
    expect(created.parentId).toBe("held-parent");
    expect(created.metadata).toEqual({
      edit: {
        sourceKind: "variation",
        parentHeldId: "held-parent",
        parentAssetId: null,
        editMode: "instruction",
        strength: null,
      },
    });
    expect(credits.deduct.mock.calls[0]![3]).toMatch(/^Edited thumbnail/);
    expect(result).toMatchObject({
      imageId: "held-new",
      parentImageId: "held-parent",
      held: true,
    });
  });

  it("remembers a saved-asset parent for when the result is saved", async () => {
    const { processor, holds } = setup();
    await processor.process(
      job({
        source: { kind: "variation", ref: "bucket/u1/123-thumbnail.png" },
        parentAssetId: "asset-1",
      }),
    );
    const created = holds.create.mock.calls[0]![0] as Record<string, any>;
    expect(created.parentId).toBeNull();
    expect(created.metadata.parentAssetId).toBe("asset-1");
  });

  it("saves jobs from clients without a session directly as assets (pre-hold)", async () => {
    const { processor, storage, holds } = setup();
    prisma.generatedImage.findFirst.mockResolvedValue(null);

    const result = await processor.process(
      job({
        workflowId: undefined,
        source: { kind: "variation", ref: "bucket/u1/p.png" },
        parentImageId: "gone",
      }),
    );

    expect(holds.create).not.toHaveBeenCalled();
    expect(storage.uploadBuffer.mock.calls[0]![1]).toMatch(
      /^u1\/\d+-thumbnail\.png$/,
    );
    const created = prisma.generatedImage.create.mock.calls[0]![0].data;
    expect(created.parentImageId).toBeNull(); // parent deleted meanwhile
    expect(result).toMatchObject({
      imageId: "img-new",
      held: false,
      workflowId: null,
    });
  });

  it("passes strength for img2img references", async () => {
    const { processor, aiEngine } = setup();
    await processor.process(
      job({
        provider: "stability-ai",
        model: undefined,
        source: { kind: "upload", ref: "bucket/u1/references/r.png" },
        strength: 0.35,
        editMode: "img2img",
      }),
    );
    expect(aiEngine.generateImage).toHaveBeenCalledWith(
      "red sky",
      expect.objectContaining({ strength: 0.35 }),
    );
  });

  it("sends no source image for text-to-image jobs", async () => {
    const { processor, aiEngine } = setup();
    await processor.process(job({}));
    expect(loadImageInput).not.toHaveBeenCalled();
    expect(aiEngine.generateImage).toHaveBeenCalledWith(
      "red sky",
      expect.objectContaining({ imageUrl: undefined }),
    );
  });

  it("still supports jobs queued with the legacy imageUrl field", async () => {
    const { processor, aiEngine } = setup();
    await processor.process(job({ imageUrl: "data:image/png;base64,TEdH" }));
    expect(aiEngine.generateImage).toHaveBeenCalledWith(
      "red sky",
      expect.objectContaining({ imageUrl: "data:image/png;base64,TEdH" }),
    );
  });

  it("fails with a friendly source error (and no charge) when the source can't load", async () => {
    const { processor, aiEngine, credits } = setup();
    loadImageInput.mockRejectedValue(new Error("403"));
    await expect(
      processor.process(
        job({ source: { kind: "variation", ref: "bucket/u1/p.png" } }),
      ),
    ).rejects.toThrow(/Source image error/);
    expect(aiEngine.generateImage).not.toHaveBeenCalled();
    expect(credits.deduct).not.toHaveBeenCalled();
  });

  it("publishes the job id, parent and session with the completion event", async () => {
    const { processor, events } = setup();
    await processor.onCompleted({ id: "42" } as any, {
      userId: "u1",
      key: "k",
      bucket: "b",
      imageId: "held-new",
      parentImageId: "held-parent",
      workflowId: "wf-0123456789",
      held: true,
    });
    expect(events.publish).toHaveBeenCalledWith("thumbnail:completed", {
      userId: "u1",
      key: "k",
      bucket: "b",
      imageId: "held-new",
      jobId: "42",
      parentImageId: "held-parent",
      workflowId: "wf-0123456789",
      held: true,
    });
  });
});
