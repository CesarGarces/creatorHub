import { describe, expect, it } from "vitest";
import {
  DEFAULT_IMAGE_TO_VIDEO_PROMPT,
  IMAGE_TO_VIDEO_IDENTITY_HINT,
  buildImageToVideoPrompt,
  resolveVideoModelCapabilities,
  type VideoCapabilityInput,
} from "../index";

const video = (
  overrides: Partial<VideoCapabilityInput>,
): VideoCapabilityInput => ({
  providerSlug: "siliconflow-video",
  modelId: "m",
  taskType: "video-generation",
  supportsVision: false,
  tags: ["video"],
  supportsImageToVideo: null,
  supportsTextToVideo: null,
  ...overrides,
});

describe("resolveVideoModelCapabilities", () => {
  it("reports nothing for non-video models", () => {
    expect(
      resolveVideoModelCapabilities(
        video({ taskType: "image-generation", modelId: "x-i2v" }),
      ),
    ).toEqual({
      textToVideo: false,
      imageToVideo: false,
      requiresImage: false,
    });
  });

  it.each([
    // provider, model, vision, tags → [t2v, i2v, requiresImage]
    [
      "siliconflow-video",
      "Wan-AI/Wan2.2-T2V-A14B",
      false,
      ["video"],
      [true, false, false],
    ],
    [
      "siliconflow-video",
      "Wan-AI/Wan2.2-I2V-A14B",
      false,
      ["video"],
      [false, true, true],
    ],
    [
      "openrouter",
      "bytedance/seedance-2",
      true,
      ["video"],
      [true, true, false],
    ],
    ["openrouter", "runway/gen-4", false, ["video"], [true, false, false]],
    ["openrouter", "kling/v2.1-i2v", false, [], [false, true, true]],
    [
      "siliconflow-video",
      "vendor/new-model",
      false,
      ["video", "image-to-video"],
      [true, true, false],
    ],
  ] as const)(
    "%s %s",
    (providerSlug, modelId, supportsVision, tags, [t2v, i2v, only]) => {
      expect(
        resolveVideoModelCapabilities(
          video({ providerSlug, modelId, supportsVision, tags: [...tags] }),
        ),
      ).toEqual({ textToVideo: t2v, imageToVideo: i2v, requiresImage: only });
    },
  );

  it("doesn't treat vision on non-OpenRouter providers as image input", () => {
    expect(
      resolveVideoModelCapabilities(
        video({ modelId: "Wan-AI/Wan2.2-T2V-A14B", supportsVision: true }),
      ).imageToVideo,
    ).toBe(false);
  });

  it("lets admin overrides win", () => {
    expect(
      resolveVideoModelCapabilities(
        video({
          modelId: "Wan-AI/Wan2.2-T2V-A14B",
          supportsImageToVideo: true,
        }),
      ),
    ).toEqual({ textToVideo: true, imageToVideo: true, requiresImage: false });
    expect(
      resolveVideoModelCapabilities(
        video({
          providerSlug: "openrouter",
          modelId: "bytedance/seedance-2",
          supportsVision: true,
          supportsTextToVideo: false,
        }),
      ),
    ).toEqual({ textToVideo: false, imageToVideo: true, requiresImage: true });
  });
});

describe("buildImageToVideoPrompt", () => {
  it("keeps the user's motion and asks to preserve the source", () => {
    expect(buildImageToVideoPrompt("slow zoom in")).toBe(
      `slow zoom in. ${IMAGE_TO_VIDEO_IDENTITY_HINT}`,
    );
    expect(buildImageToVideoPrompt("Camera pans left!")).toBe(
      `Camera pans left! ${IMAGE_TO_VIDEO_IDENTITY_HINT}`,
    );
  });

  it("uses a gentle default when no motion is given", () => {
    for (const empty of [undefined, null, "", "   "]) {
      expect(buildImageToVideoPrompt(empty)).toBe(
        `${DEFAULT_IMAGE_TO_VIDEO_PROMPT} ${IMAGE_TO_VIDEO_IDENTITY_HINT}`,
      );
    }
  });
});
