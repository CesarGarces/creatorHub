// ─────────────────────────────────────────────────────────────────────────────
// Image model capabilities (text-to-image vs. image-to-image / editing)
//
// Single source of truth shared by the API (model catalog + request
// validation), the thumbnail worker and the web model selector, so the UI can
// never offer an edit flow the backend would reject.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * How a model consumes a source image:
 *  - "instruction": the model edits the image following the prompt
 *    (FLUX Kontext, Gemini image, GPT Image, Qwen-Image-Edit…). Composition
 *    and subject are preserved by the model itself; no strength knob.
 *  - "img2img": classic diffusion image-to-image. The source is partially
 *    re-noised; `strength` (denoising) controls how far the result may drift.
 */
export type ImageEditMode = "instruction" | "img2img";

export interface ImageModelCapabilities {
  /** Generates an image from a text prompt alone. */
  textToImage: boolean;
  /** Accepts a source image and produces an edited version of it. */
  imageToImage: boolean;
  /** Accepts an uploaded / URL "reference image" as input. */
  referenceImage: boolean;
  /** Supports masked inpainting (admin-declared; no mask UI yet). */
  inpainting: boolean;
  /** Honors a `strength` (denoising) parameter for image-to-image. */
  strength: boolean;
  /** How a source image is used, or null when images are not accepted. */
  editMode: ImageEditMode | null;
}

/** The subset of `ModelMetadata` the resolver needs. */
export interface ImageCapabilityInput {
  providerSlug: string;
  modelId: string;
  taskType: string;
  supportsVision?: boolean | null;
  tags?: string[] | null;
  /** Admin override (`ModelMetadata.supportsImageToImage`); null = infer. */
  supportsImageToImage?: boolean | null;
  /** Admin override (`ModelMetadata.supportsInpainting`); null = infer. */
  supportsInpainting?: boolean | null;
}

/** Where the source image of an image-to-image request comes from. */
export type ImageSourceKind = "variation" | "upload" | "url";

/** Denoising strength bounds for "img2img" models (0 = keep, 1 = replace). */
export const IMAGE_EDIT_STRENGTH = {
  min: 0.1,
  max: 1,
  step: 0.05,
  default: 0.6,
} as const;

/** Largest source / reference image accepted (decoded bytes). */
export const IMAGE_SOURCE_MAX_BYTES = 10 * 1024 * 1024;

/** MIME types accepted as a source / reference image. */
export const IMAGE_SOURCE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

/** Error code returned when a model can't take a source image. */
export const IMAGE_TO_IMAGE_UNSUPPORTED = "IMAGE_TO_IMAGE_UNSUPPORTED";

export const TEXT_ONLY_IMAGE_CAPABILITIES: ImageModelCapabilities = {
  textToImage: true,
  imageToImage: false,
  referenceImage: false,
  inpainting: false,
  strength: false,
  editMode: null,
};

const NO_IMAGE_CAPABILITIES: ImageModelCapabilities = {
  ...TEXT_ONLY_IMAGE_CAPABILITIES,
  textToImage: false,
};

/** Tags (set by provider sync or admins) that declare editing support. */
const EDIT_TAGS = new Set([
  "image-editing",
  "image-edit",
  "image-to-image",
  "img2img",
  "i2i",
  "editing",
]);

/**
 * Providers whose runtime implementation forwards a source image, and the
 * mode they use. A model can only be image-to-image capable if its provider
 * actually sends the image. Anything else would be silently ignored.
 */
const EDIT_CAPABLE_PROVIDERS: Record<string, ImageEditMode> = {
  siliconflow: "instruction",
  openrouter: "instruction",
  openai: "instruction",
  gemini: "instruction",
  "stability-ai": "img2img",
  mock: "img2img",
};

/** SiliconFlow models known to accept an input image. */
const SILICONFLOW_EDIT_MODEL = /kontext|image-edit|qwen-image-edit/i;
/** OpenAI Images API models with an `/images/edits` endpoint. */
const OPENAI_EDIT_MODEL = /^gpt-image|^dall-e-2$/i;

function inferImageToImage(input: ImageCapabilityInput): boolean {
  const provider = input.providerSlug;
  if (!(provider in EDIT_CAPABLE_PROVIDERS)) return false;

  const tags = (input.tags ?? []).map((t) => t.toLowerCase());
  if (tags.some((t) => EDIT_TAGS.has(t))) return true;

  switch (provider) {
    case "siliconflow":
      return SILICONFLOW_EDIT_MODEL.test(input.modelId);
    case "openai":
      return OPENAI_EDIT_MODEL.test(input.modelId);
    case "openrouter":
      // OpenRouter sync sets supportsVision when the model's input modality
      // includes images. For image models that means it can edit images.
      return input.supportsVision === true;
    case "gemini":
    case "stability-ai":
    case "mock":
      return true;
    default:
      return false;
  }
}

/**
 * Resolves what an image model can do. Explicit admin overrides win. The
 * rest is inferred from the provider implementation, model id, tags and
 * vision flag.
 */
export function resolveImageModelCapabilities(
  input: ImageCapabilityInput,
): ImageModelCapabilities {
  if (input.taskType !== "image-generation") return NO_IMAGE_CAPABILITIES;

  const imageToImage =
    typeof input.supportsImageToImage === "boolean"
      ? input.supportsImageToImage
      : inferImageToImage(input);

  const editMode: ImageEditMode | null = imageToImage
    ? (EDIT_CAPABLE_PROVIDERS[input.providerSlug] ?? "instruction")
    : null;

  return {
    textToImage: true,
    imageToImage,
    referenceImage: imageToImage,
    inpainting: imageToImage && input.supportsInpainting === true,
    strength: editMode === "img2img",
    editMode,
  };
}

/** Clamps a requested strength into the supported range (or the default). */
export function clampImageEditStrength(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return IMAGE_EDIT_STRENGTH.default;
  return Math.min(
    IMAGE_EDIT_STRENGTH.max,
    Math.max(IMAGE_EDIT_STRENGTH.min, n),
  );
}
