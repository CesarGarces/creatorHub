import { beforeEach, describe, expect, it, vi } from "vitest";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "@creator-hub/auth";

vi.mock("@creator-hub/database", async (importOriginal) => {
  const { prismaMock } = await import("../../../__tests__/helpers/prisma-mock");
  return { ...(await importOriginal<object>()), prisma: prismaMock };
});

import {
  prismaMock,
  resetPrismaMock,
} from "../../../__tests__/helpers/prisma-mock";
import { AIService } from "../ai.service";
import { AIController } from "../ai.controller";

describe("AIService", () => {
  const service = new AIService();

  beforeEach(() => resetPrismaMock());

  describe("getActiveProviders", () => {
    it("only queries active providers and maps them to the public shape", async () => {
      prismaMock.provider.findMany.mockResolvedValue([
        {
          slug: "flux-pro",
          name: "Flux Pro",
          tier: "PRO",
          costPerCredit: 5,
          model: "bfl/flux-pro",
          supportedTasks: ["image-generation"],
          modes: [
            { mode: { slug: "image", isActive: true } },
            { mode: { slug: "legacy", isActive: false } },
          ],
        },
        {
          slug: "sd",
          name: "Stable Diffusion",
          tier: "FREE",
          costPerCredit: 1,
          model: "sd-xl",
          supportedTasks: [],
          modes: [],
        },
      ]);

      const result = await service.getActiveProviders();

      expect(prismaMock.provider.findMany.mock.calls[0]![0].where).toEqual({
        isActive: true,
      });
      expect(result).toEqual([
        {
          id: "flux-pro",
          name: "Flux Pro",
          displayName: "Flux Pro",
          tier: "pro",
          costPerCredit: 5,
          model: "bfl/flux-pro",
          supportedTasks: ["image-generation"],
          modes: ["image"],
        },
        expect.objectContaining({ id: "sd", tier: "free", modes: [] }),
      ]);
    });
  });

  describe("getActiveModels", () => {
    beforeEach(() => prismaMock.modelMetadata.findMany.mockResolvedValue([]));

    it("returns all active models when no task types are given", async () => {
      await service.getActiveModels();

      expect(prismaMock.modelMetadata.findMany.mock.calls[0]![0].where).toEqual(
        { isActive: true },
      );
    });

    it("parses, trims and drops empty task types", async () => {
      await service.getActiveModels(" image-generation, ,text-generation ,");

      expect(prismaMock.modelMetadata.findMany.mock.calls[0]![0].where).toEqual(
        {
          isActive: true,
          taskType: { in: ["image-generation", "text-generation"] },
        },
      );
    });

    it("treats a string of only commas as 'no filter'", async () => {
      await service.getActiveModels(",,");

      expect(prismaMock.modelMetadata.findMany.mock.calls[0]![0].where).toEqual(
        { isActive: true },
      );
    });

    it("maps tiers to lowercase pro/free", async () => {
      prismaMock.modelMetadata.findMany.mockResolvedValue([
        {
          id: "m1",
          providerSlug: "openrouter",
          modelId: "anthropic/claude",
          displayName: "Claude",
          taskType: "text-generation",
          tier: "PRO",
          creditCost: 3,
          isActive: true,
          supportsStreaming: true,
          supportsVision: false,
          description: null,
          tags: ["chat"],
          profitMargin: 0.4,
        },
      ]);

      const [model] = await service.getActiveModels();

      expect(model).toEqual({
        id: "m1",
        providerSlug: "openrouter",
        modelId: "anthropic/claude",
        displayName: "Claude",
        taskType: "text-generation",
        tier: "pro",
        creditCost: 3,
        isActive: true,
        supportsStreaming: true,
        supportsVision: false,
        description: null,
        tags: ["chat"],
        capabilities: {
          textToImage: false,
          imageToImage: false,
          referenceImage: false,
          inpainting: false,
          strength: false,
          editMode: null,
        },
        videoCapabilities: {
          textToVideo: false,
          imageToVideo: false,
          requiresImage: false,
        },
      });
      // Internal pricing data must not leak to the client.
      expect(model).not.toHaveProperty("profitMargin");
    });

    it("exposes image-to-image capabilities for image models", async () => {
      const base = {
        taskType: "image-generation",
        tier: "PRO",
        creditCost: 10,
        isActive: true,
        supportsStreaming: false,
        description: null,
        supportsImageToImage: null,
        supportsInpainting: null,
      };
      prismaMock.modelMetadata.findMany.mockResolvedValue([
        {
          ...base,
          id: "kontext",
          providerSlug: "siliconflow",
          modelId: "black-forest-labs/FLUX.1-Kontext-max",
          displayName: "FLUX Kontext Max",
          supportsVision: true,
          tags: ["image-editing"],
        },
        {
          ...base,
          id: "turbo",
          providerSlug: "siliconflow",
          modelId: "Tongyi-MAI/Z-Image-Turbo",
          displayName: "Z-Image Turbo",
          supportsVision: false,
          tags: ["fast"],
        },
        {
          ...base,
          id: "override",
          providerSlug: "openrouter",
          modelId: "google/gemini-3.1-flash-image",
          displayName: "Gemini",
          supportsVision: true,
          tags: [],
          supportsImageToImage: false, // admin override wins
        },
      ]);

      const [kontext, turbo, override] =
        await service.getActiveModels("image-generation");

      expect(kontext!.capabilities).toMatchObject({
        textToImage: true,
        imageToImage: true,
        referenceImage: true,
        editMode: "instruction",
        strength: false,
      });
      expect(turbo!.capabilities).toMatchObject({
        textToImage: true,
        imageToImage: false,
        editMode: null,
      });
      expect(override!.capabilities.imageToImage).toBe(false);
    });

    it("exposes image-to-video vs text-to-video for video models", async () => {
      const base = {
        taskType: "video-generation",
        tier: "FREE",
        creditCost: 50,
        isActive: true,
        supportsStreaming: false,
        supportsVision: false,
        description: null,
        tags: ["video"],
        supportsImageToVideo: null,
        supportsTextToVideo: null,
      };
      prismaMock.modelMetadata.findMany.mockResolvedValue([
        {
          ...base,
          id: "t2v",
          providerSlug: "siliconflow-video",
          modelId: "Wan-AI/Wan2.2-T2V-A14B",
          displayName: "Wan T2V",
        },
        {
          ...base,
          id: "i2v",
          providerSlug: "siliconflow-video",
          modelId: "Wan-AI/Wan2.2-I2V-A14B",
          displayName: "Wan I2V",
        },
        {
          ...base,
          id: "both",
          providerSlug: "openrouter",
          modelId: "bytedance/seedance-2",
          displayName: "Seedance 2",
          supportsVision: true, // accepts frame images
        },
      ]);

      const [t2v, i2v, both] =
        await service.getActiveModels("video-generation");
      expect(t2v!.videoCapabilities).toEqual({
        textToVideo: true,
        imageToVideo: false,
        requiresImage: false,
      });
      expect(i2v!.videoCapabilities).toEqual({
        textToVideo: false,
        imageToVideo: true,
        requiresImage: true,
      });
      expect(both!.videoCapabilities).toEqual({
        textToVideo: true,
        imageToVideo: true,
        requiresImage: false,
      });
      // Video models aren't image editors.
      expect(both!.capabilities.imageToImage).toBe(false);
    });
  });
});

describe("AIController", () => {
  it("requires authentication", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AIController)).toEqual([
      JwtAuthGuard,
    ]);
  });

  it("delegates to AIService", async () => {
    const aiService = {
      getActiveProviders: vi.fn().mockResolvedValue(["p"]),
      getActiveModels: vi.fn().mockResolvedValue(["m"]),
    };
    const controller = new AIController(aiService as never);

    expect(await controller.getProviders()).toEqual(["p"]);
    expect(await controller.getModels("image-generation")).toEqual(["m"]);
    expect(aiService.getActiveModels).toHaveBeenCalledWith("image-generation");
  });
});
