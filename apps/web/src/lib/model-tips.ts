/**
 * Model tips: what each model is best for, and which models of a list stand
 * out (lowest cost, top quality). Shown in the model menu (`ProviderSelect`)
 * and in Settings → AI models (ARCHITECTURE.md §2g).
 *
 * Built only from data the catalog already has — the tags the provider sync
 * infers (`fast`, `high-quality`, `long-context`…), `supportsVision`, the
 * credit cost and the task type — so tips stay right when models change and
 * are translated like the rest of the UI. Kept free of React for testing.
 */
import { modelCategoryOf } from "@creator-hub/shared-types";

/** What a model is good at, most telling first (the order tips use). */
export const MODEL_USES = [
  "vision",
  "multilingual",
  "quality",
  "fast",
  "longContext",
  "imageEditing",
  "imageToVideo",
  "textToVideo",
  "longForm",
  "budget",
] as const;

export type ModelUse = (typeof MODEL_USES)[number];

/** Catalog tags (`ModelMetadata.tags`) and the use each one stands for. */
const TAG_USES: Readonly<Record<string, ModelUse>> = {
  fast: "fast",
  "high-quality": "quality",
  premium: "quality",
  "long-context": "longContext",
  multilingual: "multilingual",
  "image-editing": "imageEditing",
  "image-to-video": "imageToVideo",
  "text-to-video": "textToVideo",
  "long-form": "longForm",
  cheap: "budget",
};

/** Tags that mark a model as top quality. */
const QUALITY_TAGS = new Set(["high-quality", "premium"]);

/** The fields of a catalog model (`GET /ai/models`) tips read. */
export interface TipModel {
  modelId: string;
  taskType: string;
  creditCost: number;
  supportsVision: boolean;
  tags: readonly string[];
}

/** Most uses a tip names (it must fit on one line in a menu). */
export const MAX_TIP_USES = 2;

/**
 * What the model is best for, most telling first (at most `max`). Empty
 * when nothing stands out — the tip then names the category's everyday use.
 */
export function modelUses(model: TipModel, max = MAX_TIP_USES): ModelUse[] {
  const uses = new Set<ModelUse>();
  for (const tag of model.tags) {
    const use = TAG_USES[tag.toLowerCase()];
    if (use) uses.add(use);
  }
  if (model.supportsVision) {
    // Text models: they read images. Video models: they start from one.
    const category = modelCategoryOf(model.taskType);
    if (category === "text") uses.add("vision");
    if (category === "video") uses.add("imageToVideo");
  }
  return MODEL_USES.filter((use) => uses.has(use)).slice(0, max);
}

export type ModelBadge = "lowestCost" | "topQuality";

/**
 * Models that stand out in a list (by `modelId`). A badge is only given
 * when it tells models apart: "Lowest cost" when not every model costs the
 * same, "Top quality" when some — not all — models are tagged for quality.
 */
export function modelBadges(
  models: readonly TipModel[],
): Map<string, ModelBadge[]> {
  const badges = new Map<string, ModelBadge[]>();
  if (models.length < 2) return badges;

  const add = (model: TipModel, badge: ModelBadge) =>
    badges.set(model.modelId, [...(badges.get(model.modelId) ?? []), badge]);

  const costs = models.map((m) => m.creditCost);
  const lowest = Math.min(...costs);
  if (costs.some((cost) => cost !== lowest)) {
    for (const model of models) {
      if (model.creditCost === lowest) add(model, "lowestCost");
    }
  }

  const quality = models.filter((m) =>
    m.tags.some((tag) => QUALITY_TAGS.has(tag.toLowerCase())),
  );
  if (quality.length > 0 && quality.length < models.length) {
    for (const model of quality) add(model, "topQuality");
  }
  return badges;
}
