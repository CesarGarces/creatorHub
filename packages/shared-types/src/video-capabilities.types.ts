// ─────────────────────────────────────────────────────────────────────────────
// Video model capabilities (text-to-video vs. image-to-video)
//
// Shared by the API (model catalog + request validation), the video worker
// and the web model selector, so the UI never offers a combination the
// backend would reject.
// ─────────────────────────────────────────────────────────────────────────────

export interface VideoModelCapabilities {
  /** Generates a video from a text prompt alone. */
  textToVideo: boolean;
  /** Accepts an image as the starting frame / source (image-to-video). */
  imageToVideo: boolean;
  /** Only works with a source image (image-to-video only). */
  requiresImage: boolean;
}

/** The subset of `ModelMetadata` the resolver needs. */
export interface VideoCapabilityInput {
  providerSlug: string;
  modelId: string;
  taskType: string;
  supportsVision?: boolean | null;
  tags?: string[] | null;
  /** Admin override (`ModelMetadata.supportsImageToVideo`); null = infer. */
  supportsImageToVideo?: boolean | null;
  /** Admin override (`ModelMetadata.supportsTextToVideo`); null = infer. */
  supportsTextToVideo?: boolean | null;
}

/** Error code returned when a video model can't start from an image. */
export const IMAGE_TO_VIDEO_UNSUPPORTED = "IMAGE_TO_VIDEO_UNSUPPORTED";
/** Error code returned when an image-to-video-only model gets no image. */
export const VIDEO_SOURCE_IMAGE_REQUIRED = "VIDEO_SOURCE_IMAGE_REQUIRED";

/**
 * Used when the user attaches an image without describing any motion: a
 * gentle animation that keeps the picture as it is.
 */
export const DEFAULT_IMAGE_TO_VIDEO_PROMPT =
  "Animate this image with subtle, natural motion and a slow camera move.";

/** Appended to motion prompts so the video keeps the source's identity. */
export const IMAGE_TO_VIDEO_IDENTITY_HINT =
  "Keep the subject, composition, colors and style of the source image.";

const NO_VIDEO_CAPABILITIES: VideoModelCapabilities = {
  textToVideo: false,
  imageToVideo: false,
  requiresImage: false,
};

/** Image-to-video-only model ids (e.g. Wan2.2-I2V). */
const IMAGE_ONLY_MODEL = /(^|[^a-z])i2v([^a-z]|$)|image-to-video|img2vid/i;
/** Tags (set by provider sync or admins) that declare image input. */
const IMAGE_TO_VIDEO_TAGS = new Set(["i2v", "image-to-video", "img2vid"]);

/**
 * Resolves what a video model can do. Explicit admin overrides win; the rest
 * is inferred from the model id, tags and — for OpenRouter, whose sync sets
 * `supportsVision` when a model accepts frame images — the vision flag.
 */
export function resolveVideoModelCapabilities(
  input: VideoCapabilityInput,
): VideoModelCapabilities {
  if (input.taskType !== "video-generation") return NO_VIDEO_CAPABILITIES;

  const imageOnly = IMAGE_ONLY_MODEL.test(input.modelId);
  const tags = (input.tags ?? []).map((t) => t.toLowerCase());

  const inferredImage =
    imageOnly ||
    tags.some((t) => IMAGE_TO_VIDEO_TAGS.has(t)) ||
    (input.providerSlug === "openrouter" && input.supportsVision === true);

  const imageToVideo =
    typeof input.supportsImageToVideo === "boolean"
      ? input.supportsImageToVideo
      : inferredImage;
  const textToVideo =
    typeof input.supportsTextToVideo === "boolean"
      ? input.supportsTextToVideo
      : !imageOnly;

  return {
    textToVideo,
    imageToVideo,
    requiresImage: imageToVideo && !textToVideo,
  };
}

/**
 * The prompt sent for an image-to-video request: the user's motion prompt
 * (or a gentle default) plus a hint to keep the source's look.
 */
export function buildImageToVideoPrompt(motionPrompt?: string | null): string {
  const motion = motionPrompt?.trim() || DEFAULT_IMAGE_TO_VIDEO_PROMPT;
  const sentence = /[.!?]$/.test(motion) ? motion : `${motion}.`;
  return `${sentence} ${IMAGE_TO_VIDEO_IDENTITY_HINT}`;
}

/**
 * Where an image-to-video source comes from:
 *  - `variation`: a (held) thumbnail variation, by id;
 *  - `asset`: a saved image asset, by id;
 *  - `upload`: an image uploaded from the device (base64 data URI);
 *  - `url`: a public https image URL.
 */
export type VideoSourceRequest =
  | { kind: "variation"; heldImageId: string }
  | { kind: "asset"; assetId: string }
  | { kind: "upload"; dataUri: string }
  | { kind: "url"; url: string };
