import { describe, expect, it } from "vitest";
import {
  IMAGE_EDIT_STRENGTH,
  clampImageEditStrength,
  resolveImageModelCapabilities,
  type ImageCapabilityInput,
} from "../index";

const image = (
  overrides: Partial<ImageCapabilityInput>,
): ImageCapabilityInput => ({
  providerSlug: "siliconflow",
  modelId: "m",
  taskType: "image-generation",
  supportsVision: false,
  tags: [],
  supportsImageToImage: null,
  supportsInpainting: null,
  ...overrides,
});

describe("resolveImageModelCapabilities", () => {
  it("reports nothing for non-image models", () => {
    const caps = resolveImageModelCapabilities(
      image({ taskType: "text-generation", supportsVision: true }),
    );
    expect(caps).toEqual({
      textToImage: false,
      imageToImage: false,
      referenceImage: false,
      inpainting: false,
      strength: false,
      editMode: null,
    });
  });

  it.each([
    ["siliconflow", "black-forest-labs/FLUX.1-Kontext-max", [], false, true],
    ["siliconflow", "Qwen/Qwen-Image-Edit-2509", [], false, true],
    ["siliconflow", "Tongyi-MAI/Z-Image-Turbo", ["fast"], false, false],
    ["siliconflow", "black-forest-labs/FLUX.2-pro", [], false, false],
    ["openrouter", "google/gemini-3.1-flash-image", [], true, true],
    ["openrouter", "openai/gpt-image-1-mini", [], false, false],
    ["openai", "gpt-image-1", [], false, true],
    ["openai", "dall-e-3", [], false, false],
    ["stability-ai", "stable-diffusion-3", [], false, true],
    ["flux", "flux-dev", ["image-editing"], false, false],
    ["z-image-turbo", "Z-Image-Turbo", [], false, false],
  ])(
    "%s %s → imageToImage=%s",
    (providerSlug, modelId, tags, supportsVision, expected) => {
      const caps = resolveImageModelCapabilities(
        image({ providerSlug, modelId, tags, supportsVision }),
      );
      expect(caps.textToImage).toBe(true);
      expect(caps.imageToImage).toBe(expected);
      expect(caps.referenceImage).toBe(expected);
    },
  );

  it("treats editing tags as a capability declaration", () => {
    expect(
      resolveImageModelCapabilities(
        image({ modelId: "vendor/new-model", tags: ["Image-Editing"] }),
      ).imageToImage,
    ).toBe(true);
  });

  it("lets the admin override win in both directions", () => {
    expect(
      resolveImageModelCapabilities(
        image({
          modelId: "black-forest-labs/FLUX.2-pro",
          supportsImageToImage: true,
        }),
      ).imageToImage,
    ).toBe(true);
    expect(
      resolveImageModelCapabilities(
        image({
          modelId: "black-forest-labs/FLUX.1-Kontext-max",
          supportsImageToImage: false,
        }),
      ).imageToImage,
    ).toBe(false);
  });

  it("distinguishes instruction editors from strength-based img2img", () => {
    const kontext = resolveImageModelCapabilities(
      image({ modelId: "black-forest-labs/FLUX.1-Kontext-max" }),
    );
    expect(kontext).toMatchObject({ editMode: "instruction", strength: false });

    const sd3 = resolveImageModelCapabilities(
      image({ providerSlug: "stability-ai", modelId: "stable-diffusion-3" }),
    );
    expect(sd3).toMatchObject({ editMode: "img2img", strength: true });
  });

  it("only reports inpainting when declared on an editing model", () => {
    expect(
      resolveImageModelCapabilities(
        image({
          providerSlug: "stability-ai",
          modelId: "sd3",
          supportsInpainting: true,
        }),
      ).inpainting,
    ).toBe(true);
    expect(
      resolveImageModelCapabilities(
        image({
          modelId: "Tongyi-MAI/Z-Image-Turbo",
          supportsInpainting: true,
        }),
      ).inpainting,
    ).toBe(false);
  });
});

describe("clampImageEditStrength", () => {
  it("clamps into range and defaults invalid input", () => {
    expect(clampImageEditStrength(0.42)).toBe(0.42);
    expect(clampImageEditStrength(5)).toBe(IMAGE_EDIT_STRENGTH.max);
    expect(clampImageEditStrength(-1)).toBe(IMAGE_EDIT_STRENGTH.min);
    expect(clampImageEditStrength("nope")).toBe(IMAGE_EDIT_STRENGTH.default);
    expect(clampImageEditStrength(undefined)).toBe(IMAGE_EDIT_STRENGTH.default);
  });
});
