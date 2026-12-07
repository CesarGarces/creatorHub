import {
  resolveImageModelCapabilities,
  resolveVideoModelCapabilities,
  type ImageModelCapabilities,
  type VideoModelCapabilities,
} from "@creator-hub/shared-types";

/**
 * Capability a tool can require from the models it lists: editing a source
 * image, or starting a video from an image.
 */
export type RequiredModelCapability = "imageToImage" | "imageToVideo";

/** The model fields needed to work out what it can do. */
export interface CapabilityModel {
  providerSlug: string;
  modelId: string;
  taskType: string;
  tier?: "free" | "pro";
  supportsVision?: boolean;
  tags?: string[];
  /** Sent by the API; resolved locally when talking to an older API. */
  capabilities?: ImageModelCapabilities;
  /** Video models (sent by the API; resolved locally otherwise). */
  videoCapabilities?: VideoModelCapabilities;
}

export function getModelCapabilities(
  model: CapabilityModel,
): ImageModelCapabilities {
  return model.capabilities ?? resolveImageModelCapabilities(model);
}

export function getVideoCapabilities(
  model: CapabilityModel,
): VideoModelCapabilities {
  return model.videoCapabilities ?? resolveVideoModelCapabilities(model);
}

export function modelSupports(
  model: CapabilityModel,
  capability: RequiredModelCapability,
): boolean {
  return capability === "imageToVideo"
    ? getVideoCapabilities(model).imageToVideo
    : getModelCapabilities(model)[capability];
}

/** Pro models can't be used on the free plan (mirrors ProviderSelect). */
export function isModelLocked(
  model: CapabilityModel,
  plan: string | null | undefined,
): boolean {
  return model.tier === "pro" && plan === "FREE";
}

/**
 * The model to switch to when the current one can't take a source image:
 * the first usable model (in menu order: favorites first) that can. Null if
 * none of the user's models qualifies.
 */
export function pickCompatibleModel<T extends CapabilityModel>(
  models: T[],
  capability: RequiredModelCapability,
  plan: string | null | undefined,
): T | null {
  return (
    models.find(
      (m) => modelSupports(m, capability) && !isModelLocked(m, plan),
    ) ?? null
  );
}

/** Why no model can be used for editing, so the UI can say what to do. */
export function compatibilityGap(
  models: CapabilityModel[],
  capability: RequiredModelCapability,
  plan: string | null | undefined,
): "none" | "locked" | null {
  const capable = models.filter((m) => modelSupports(m, capability));
  if (capable.length === 0) return "none";
  if (capable.every((m) => isModelLocked(m, plan))) return "locked";
  return null;
}
