import { resolveVideoModelCapabilities } from "@creator-hub/shared-types";
import type { ModelOption } from "@/components/provider-select";
import type { VideoSourceAttachment } from "@/lib/video/video-source";
import { REFERENCE_IMAGE, VARIATION_HAT } from "./thumbnail";

/** Video models: text-only, image-only (Wan I2V) and both (Seedance). */
function videoModel(
  model: Omit<
    ModelOption,
    "taskType" | "isActive" | "supportsStreaming" | "videoCapabilities"
  >,
): ModelOption {
  const base = {
    ...model,
    taskType: "video-generation",
    isActive: true,
    supportsStreaming: false,
  };
  // What GET /ai/models returns (capabilities resolved by the API).
  return { ...base, videoCapabilities: resolveVideoModelCapabilities(base) };
}

export const VIDEO_WAN_T2V = videoModel({
  id: "v-t2v",
  providerSlug: "siliconflow-video",
  modelId: "Wan-AI/Wan2.2-T2V-A14B",
  displayName: "Wan 2.2 Text-to-Video",
  tier: "free",
  creditCost: 50,
  supportsVision: false,
  description: "Generate videos from text prompts",
  tags: ["video"],
});

export const VIDEO_WAN_I2V = videoModel({
  id: "v-i2v",
  providerSlug: "siliconflow-video",
  modelId: "Wan-AI/Wan2.2-I2V-A14B",
  displayName: "Wan 2.2 Image-to-Video",
  tier: "free",
  creditCost: 50,
  supportsVision: false,
  description: "Animate an image",
  tags: ["video", "i2v"],
});

export const VIDEO_SEEDANCE = videoModel({
  id: "v-seedance",
  providerSlug: "openrouter",
  modelId: "bytedance/seedance-2",
  displayName: "Seedance 2",
  tier: "pro",
  creditCost: 12,
  supportsVision: true, // accepts frame images
  description: "Text or image to video, up to 15s",
  tags: ["video", "high-quality", "long-form"],
});

export const VIDEO_MODELS: ModelOption[] = [
  VIDEO_WAN_T2V,
  VIDEO_WAN_I2V,
  VIDEO_SEEDANCE,
];

/** A thumbnail variation sent with "Animate in video". */
export const SENT_VARIATION: VideoSourceAttachment = {
  kind: "variation",
  heldImageId: VARIATION_HAT.id,
  previewUrl: VARIATION_HAT.url,
  variationNumber: VARIATION_HAT.number,
  origin: "thumbnail-generator",
};

export const SENT_ASSET: VideoSourceAttachment = {
  kind: "asset",
  assetId: "asset-1",
  previewUrl: VARIATION_HAT.url,
  origin: "thumbnail-generator",
};

export const UPLOADED_IMAGE: VideoSourceAttachment = {
  kind: "upload",
  dataUri: REFERENCE_IMAGE,
  label: "my-photo.png",
};
