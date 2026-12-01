/**
 * "My models" — the models a user wants in the model menu of their tools
 * (Settings → AI models; see ARCHITECTURE.md §2g).
 *
 * This is the wire contract between the web app and the API
 * (`GET/PUT/DELETE /user/model-preferences`). Models are grouped by
 * category — text, image, video — each backed by one `ModelMetadata.taskType`.
 *
 * Per category the user either keeps every active model (`null`, the
 * default: new models show up automatically) or picks a list of model ids
 * (`ModelMetadata.modelId`). It is a display preference, not a permission:
 * the generation endpoints accept any active model, as before.
 */
export const MODEL_CATEGORIES = ["text", "image", "video"] as const;

export type ModelCategory = (typeof MODEL_CATEGORIES)[number];

/** The `ModelMetadata.taskType` each category lists. */
export const MODEL_CATEGORY_TASK_TYPES: Readonly<
  Record<ModelCategory, string>
> = {
  text: "text-generation",
  image: "image-generation",
  video: "video-generation",
};

/** Most model ids kept per category (a bound for the API and storage). */
export const MAX_MODELS_PER_CATEGORY = 200;

/** Longest model id accepted (same bound as Admin → AI Models). */
export const MAX_MODEL_ID_LENGTH = 200;

/**
 * Per category: the chosen model ids, or `null` for "every active model".
 * An empty list is never stored — it reads as `null`.
 */
export type ModelSelections = Record<ModelCategory, string[] | null>;

/** Most favorite models per category. */
export const MAX_FAVORITES_PER_CATEGORY = 20;

/**
 * Per category: the user's favorite model ids. Favorites go first in the
 * tools' model menu (so the first one is the tools' default model).
 */
export type ModelFavorites = Record<ModelCategory, string[]>;

/** Body of `GET /user/model-preferences` (and of PUT/DELETE). */
export interface UserModelPreferences {
  selections: ModelSelections;
  favorites: ModelFavorites;
  /** Last saved change; `null` = the user never customized their models. */
  updatedAt: string | null;
}

/** Every category on "all models": what users start with. */
export function defaultModelSelections(): ModelSelections {
  return { text: null, image: null, video: null };
}

/** No favorites in any category. */
export function defaultModelFavorites(): ModelFavorites {
  return { text: [], image: [], video: [] };
}

/** The category of a `ModelMetadata.taskType`, or `null` if it has none. */
export function modelCategoryOf(taskType: string): ModelCategory | null {
  for (const category of MODEL_CATEGORIES) {
    if (MODEL_CATEGORY_TASK_TYPES[category] === taskType) return category;
  }
  return null;
}

/**
 * Turns any value (stored JSON, an API body) into valid selections:
 * - each category is a list of unique, non-empty model ids (trimmed, first
 *   occurrence wins, at most `MAX_MODELS_PER_CATEGORY`) or `null`;
 * - a missing, malformed or empty list reads as `null` ("all models");
 * - unknown categories are dropped.
 *
 * Never throws; anything that isn't an object yields the defaults.
 */
export function normalizeModelSelections(value: unknown): ModelSelections {
  const result = defaultModelSelections();
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return result;
  }
  const source = value as Partial<Record<ModelCategory, unknown>>;
  for (const category of MODEL_CATEGORIES) {
    result[category] = normalizeIdList(source[category]);
  }
  return result;
}

/**
 * Turns any value into valid favorites: per category a list of unique,
 * non-empty model ids (trimmed, first occurrence wins, at most
 * `MAX_FAVORITES_PER_CATEGORY`); anything else is an empty list.
 * Never throws.
 */
export function normalizeModelFavorites(value: unknown): ModelFavorites {
  const result = defaultModelFavorites();
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return result;
  }
  const source = value as Partial<Record<ModelCategory, unknown>>;
  for (const category of MODEL_CATEGORIES) {
    result[category] =
      normalizeIdList(source[category], MAX_FAVORITES_PER_CATEGORY) ?? [];
  }
  return result;
}

function normalizeIdList(
  value: unknown,
  max = MAX_MODELS_PER_CATEGORY,
): string[] | null {
  if (!Array.isArray(value)) return null;
  const ids = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const id = entry.trim();
    if (!id || id.length > MAX_MODEL_ID_LENGTH) continue;
    ids.add(id);
    if (ids.size >= max) break;
  }
  return ids.size > 0 ? Array.from(ids) : null;
}

/** True when no category is customized. */
export function isDefaultModelSelections(selections: ModelSelections): boolean {
  return MODEL_CATEGORIES.every((category) => selections[category] === null);
}

/** True when no category has favorites. */
export function hasNoModelFavorites(favorites: ModelFavorites): boolean {
  return MODEL_CATEGORIES.every((category) => favorites[category].length === 0);
}
