import { beforeEach, describe, expect, it, vi } from "vitest";
import { BadRequestException } from "@nestjs/common";
import {
  DEFAULT_IMAGE_TO_VIDEO_PROMPT,
  IMAGE_TO_VIDEO_IDENTITY_HINT,
} from "@creator-hub/shared-types";

const prisma = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  provider: { findUnique: vi.fn() },
  modelMetadata: { findUnique: vi.fn() },
}));
const resolveProviderSlug = vi.hoisted(() => vi.fn());

vi.mock("@creator-hub/database", () => ({ prisma, resolveProviderSlug }));
vi.mock("@creator-hub/billing", () => ({ CreditService: class {} }));
vi.mock("@creator-hub/storage", () => ({ StorageService: class {} }));
vi.mock("@creator-hub/ai-engine", () => ({
  AIEngineService: class {},
  ProviderRegistry: class {},
}));
vi.mock("@nestjs/bullmq", () => ({ InjectQueue: () => () => undefined }));
vi.mock("../use-cases/marketing-event.service", () => ({
  MarketingEventService: class {},
}));
vi.mock("../video-source.service", () => ({ VideoSourceService: class {} }));

import { VideoService } from "../video.service";

const T2V = "Wan-AI/Wan2.2-T2V-A14B";
const I2V = "Wan-AI/Wan2.2-I2V-A14B";
const JOB_SOURCE = {
  kind: "variation",
  ref: "bucket/video-sources/u1/1-abc.png",
  origin: { heldImageId: "held-1" },
};

function setup() {
  const queue = { add: vi.fn(async () => ({ id: "7" })), getJob: vi.fn() };
  const sources = {
    materialize: vi.fn(async () => JOB_SOURCE),
    cleanup: vi.fn(async () => undefined),
  };
  const service = new VideoService(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    queue as any,
    sources as any,
  );
  return { service, queue, sources };
}

function givenModel(modelId: string, overrides: Record<string, unknown> = {}) {
  prisma.modelMetadata.findUnique.mockResolvedValue({
    isActive: true,
    displayName: modelId.split("/").pop(),
    creditCost: 50,
    taskType: "video-generation",
    supportsVision: false,
    tags: ["video"],
    supportsImageToVideo: null,
    supportsTextToVideo: null,
    ...overrides,
  });
}

const jobData = (queue: { add: any }) => queue.add.mock.calls[0][1];

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  prisma.user.findUnique.mockResolvedValue({ id: "u1", currentCredits: 500 });
  resolveProviderSlug.mockResolvedValue("siliconflow-video");
  prisma.provider.findUnique.mockResolvedValue({
    id: "p1",
    slug: "siliconflow-video",
    isActive: true,
    tier: "FREE",
    costPerCredit: 50,
  });
});

describe("VideoService.generate — text-to-video", () => {
  it("enqueues the prompt as is", async () => {
    const { service, queue, sources } = setup();
    givenModel(T2V);
    const result = await service.generate({
      userId: "u1",
      prompt: "a surfer at sunset",
      model: T2V,
    });
    expect(result).toEqual({
      jobId: "7",
      mode: "text-to-video",
      sourceKind: null,
    });
    expect(jobData(queue)).toMatchObject({
      prompt: "a surfer at sunset",
      motionPrompt: null,
      model: T2V,
    });
    expect(jobData(queue).source).toBeUndefined();
    expect(sources.materialize).not.toHaveBeenCalled();
  });

  it("requires a prompt without a source", async () => {
    const { service } = setup();
    await expect(
      service.generate({ userId: "u1", prompt: "  ", model: T2V }),
    ).rejects.toThrow(/Prompt is required/);
  });

  it("asks for an image when the model only does image-to-video", async () => {
    const { service, queue } = setup();
    givenModel(I2V);
    const error = await service
      .generate({ userId: "u1", prompt: "waves", model: I2V })
      .catch((e) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.getResponse()).toMatchObject({
      code: "VIDEO_SOURCE_IMAGE_REQUIRED",
      message: expect.stringContaining("needs a starting image"),
    });
    expect(queue.add).not.toHaveBeenCalled();
  });
});

describe("VideoService.generate — image-to-video", () => {
  it("copies the source, keeps the motion prompt and adds the identity hint", async () => {
    const { service, queue, sources } = setup();
    givenModel(I2V);
    const result = await service.generate({
      userId: "u1",
      prompt: "slow zoom in",
      model: I2V,
      source: { kind: "variation", heldImageId: "held-1" },
    });

    expect(sources.materialize).toHaveBeenCalledWith("u1", {
      kind: "variation",
      heldImageId: "held-1",
    });
    expect(result).toEqual({
      jobId: "7",
      mode: "image-to-video",
      sourceKind: "variation",
    });
    expect(jobData(queue)).toMatchObject({
      prompt: `slow zoom in. ${IMAGE_TO_VIDEO_IDENTITY_HINT}`,
      motionPrompt: "slow zoom in",
      source: JOB_SOURCE,
    });
    // Only references travel in the job — never image bytes.
    expect(JSON.stringify(jobData(queue))).not.toContain("base64");
  });

  it("makes the motion prompt optional", async () => {
    const { service, queue } = setup();
    givenModel(I2V);
    await service.generate({
      userId: "u1",
      model: I2V,
      source: { kind: "asset", assetId: "a1" },
    });
    expect(jobData(queue).prompt).toBe(
      `${DEFAULT_IMAGE_TO_VIDEO_PROMPT} ${IMAGE_TO_VIDEO_IDENTITY_HINT}`,
    );
    expect(jobData(queue).motionPrompt).toBeNull();
  });

  it("rejects models that can't start from an image — before copying anything", async () => {
    const { service, queue, sources } = setup();
    givenModel(T2V);
    const error = await service
      .generate({
        userId: "u1",
        model: T2V,
        source: { kind: "upload", dataUri: "data:image/png;base64,AA" },
      })
      .catch((e) => e);
    expect(error.getResponse()).toMatchObject({
      code: "IMAGE_TO_VIDEO_UNSUPPORTED",
      message: expect.stringContaining("can't start from an image"),
    });
    expect(sources.materialize).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it("accepts OpenRouter models that take frame images", async () => {
    const { service } = setup();
    resolveProviderSlug.mockResolvedValue("openrouter");
    prisma.provider.findUnique.mockResolvedValue({
      id: "p2",
      slug: "openrouter",
      isActive: true,
      tier: "PRO",
      costPerCredit: 20,
    });
    givenModel("bytedance/seedance-2", { supportsVision: true });
    await expect(
      service.generate({
        userId: "u1",
        model: "bytedance/seedance-2",
        provider: "openrouter",
        source: { kind: "url", url: "https://x.test/a.png" },
        duration: 5,
      }),
    ).resolves.toMatchObject({ mode: "image-to-video" });
  });

  it("doesn't copy the image when the user can't afford the video", async () => {
    const { service, sources } = setup();
    givenModel(I2V);
    prisma.user.findUnique.mockResolvedValue({ id: "u1", currentCredits: 1 });
    await expect(
      service.generate({
        userId: "u1",
        model: I2V,
        source: { kind: "asset", assetId: "a1" },
      }),
    ).rejects.toThrow(/Insufficient credits/);
    expect(sources.materialize).not.toHaveBeenCalled();
  });

  it("deletes the copied image if the job can't be queued", async () => {
    const { service, queue, sources } = setup();
    givenModel(I2V);
    queue.add.mockRejectedValue(new Error("redis down"));
    await expect(
      service.generate({
        userId: "u1",
        model: I2V,
        source: { kind: "asset", assetId: "a1" },
      }),
    ).rejects.toThrow("redis down");
    expect(sources.cleanup).toHaveBeenCalledWith(JOB_SOURCE.ref);
  });

  it("propagates missing-source errors from the copy step", async () => {
    const { service, sources, queue } = setup();
    givenModel(I2V);
    sources.materialize.mockRejectedValue(
      new BadRequestException("The selected variation is no longer available"),
    );
    await expect(
      service.generate({
        userId: "u1",
        model: I2V,
        source: { kind: "variation", heldImageId: "gone" },
      }),
    ).rejects.toThrow(/no longer available/);
    expect(queue.add).not.toHaveBeenCalled();
  });
});
