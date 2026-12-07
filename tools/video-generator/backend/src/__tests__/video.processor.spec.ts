import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  modelMetadata: { findUnique: vi.fn() },
  provider: { findUnique: vi.fn() },
  generatedImage: { create: vi.fn() },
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
// No ffmpeg in unit tests: thumbnail extraction is skipped.
vi.mock("ffmpeg-static", () => ({ default: null }));
vi.mock("../video-source.service", () => ({ VideoSourceService: class {} }));

import { VideoProcessor, type VideoJobData } from "../video.processor";

const fetchMock = vi.fn();

function setup() {
  const aiEngine = {
    execute: vi.fn(async () => ({
      provider: "siliconflow-video",
      model: "Wan-AI/Wan2.2-I2V-A14B",
      output: { type: "video", url: "https://sf/v.mp4" },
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
    getPresignedDownloadUrl: vi.fn(async () => "https://r2/presigned-source"),
  };
  const usage = { logUsage: vi.fn(async () => undefined) };
  const events = { publish: vi.fn(async () => undefined) };
  const sources = { cleanup: vi.fn(async () => undefined) };
  const processor = new VideoProcessor(
    aiEngine as any,
    credits as any,
    storage as any,
    usage as any,
    events as any,
    sources as any,
  );
  return { processor, aiEngine, credits, storage, sources };
}

const job = (data: Partial<VideoJobData>, opts: Record<string, unknown> = {}) =>
  ({
    id: "9",
    attemptsMade: 0,
    opts,
    data: {
      userId: "u1",
      prompt: "slow zoom in. Keep the subject…",
      motionPrompt: "slow zoom in",
      model: "Wan-AI/Wan2.2-I2V-A14B",
      provider: "siliconflow-video",
      creditCost: 50,
      width: 1280,
      height: 720,
      ...data,
    },
  }) as any;

const SOURCE = {
  kind: "variation" as const,
  ref: "bucket/video-sources/u1/1-abc.png",
  origin: { heldImageId: "held-1" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  prisma.modelMetadata.findUnique.mockResolvedValue({ isActive: true });
  prisma.provider.findUnique.mockResolvedValue({ isActive: true });
  prisma.generatedImage.create.mockImplementation(async ({ data }) => ({
    id: "video-1",
    ...data,
  }));
  loadImageInput.mockResolvedValue({ dataUri: "data:image/png;base64,U1JD" });
  fetchMock.mockResolvedValue(
    new Response(Buffer.from("mp4"), {
      headers: { "content-type": "video/mp4" },
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
});

describe("VideoProcessor image-to-video", () => {
  it("sends the starting image as a data URI and records where it came from", async () => {
    const { processor, aiEngine, storage, sources } = setup();

    const result = await processor.process(job({ source: SOURCE }));

    expect(storage.getPresignedDownloadUrl).toHaveBeenCalledWith(
      "bucket",
      "video-sources/u1/1-abc.png",
      600,
    );
    expect(loadImageInput).toHaveBeenCalledWith("https://r2/presigned-source");
    expect(aiEngine.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: "video-generation",
        prompt: "slow zoom in. Keep the subject…",
        parameters: expect.objectContaining({
          imageUrl: "data:image/png;base64,U1JD",
        }),
      }),
    );
    const created = prisma.generatedImage.create.mock.calls[0]![0].data;
    expect(created.prompt).toBe("slow zoom in"); // what the user wrote
    expect(created.metadata).toEqual({
      mode: "image-to-video",
      source: { kind: "variation", heldImageId: "held-1" },
      motionPrompt: "slow zoom in",
    });
    expect(result.videoId).toBe("video-1");
    // The job-owned copy is removed once done.
    expect(sources.cleanup).toHaveBeenCalledWith(SOURCE.ref);
  });

  it("fails clearly (no charge) when the starting image can't be loaded, and cleans up", async () => {
    const { processor, aiEngine, credits, sources } = setup();
    loadImageInput.mockRejectedValue(new Error("403"));
    await expect(processor.process(job({ source: SOURCE }))).rejects.toThrow(
      /Source image error: the starting image could not be loaded/,
    );
    expect(aiEngine.execute).not.toHaveBeenCalled();
    expect(credits.deduct).not.toHaveBeenCalled();
    expect(sources.cleanup).toHaveBeenCalledWith(SOURCE.ref);
  });

  it("cleans up after a provider failure on the last attempt", async () => {
    const { processor, aiEngine, sources } = setup();
    aiEngine.execute.mockRejectedValue(new Error("IMAGE_TO_VIDEO_UNSUPPORTED"));
    await expect(processor.process(job({ source: SOURCE }))).rejects.toThrow(
      /AI provider error/,
    );
    expect(sources.cleanup).toHaveBeenCalledWith(SOURCE.ref);
  });

  it("keeps the image for a retry when attempts remain", async () => {
    const { processor, aiEngine, sources } = setup();
    aiEngine.execute.mockRejectedValue(new Error("timeout"));
    await expect(
      processor.process(job({ source: SOURCE }, { attempts: 3 })),
    ).rejects.toThrow();
    expect(sources.cleanup).not.toHaveBeenCalled();
  });

  it("text-to-video jobs send no image", async () => {
    const { processor, aiEngine } = setup();
    await processor.process(
      job({
        model: "Wan-AI/Wan2.2-T2V-A14B",
        prompt: "a surfer",
        motionPrompt: null,
      }),
    );
    expect(loadImageInput).not.toHaveBeenCalled();
    const params = (aiEngine.execute.mock.calls[0] as any[])[0].parameters;
    expect(params.imageUrl).toBeUndefined();
    const created = prisma.generatedImage.create.mock.calls[0]![0].data;
    expect(created.prompt).toBe("a surfer");
    expect(created.metadata).toBeUndefined();
  });

  it("still runs jobs queued with the legacy imageUrl field", async () => {
    const { processor, aiEngine } = setup();
    await processor.process(
      job({ imageUrl: "data:image/png;base64,TEdH", source: undefined }),
    );
    expect(
      (aiEngine.execute.mock.calls[0] as any[])[0].parameters.imageUrl,
    ).toBe("data:image/png;base64,TEdH");
  });
});
