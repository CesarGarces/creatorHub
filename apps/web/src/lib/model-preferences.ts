/**
 * "My models" rules (Settings → AI models, ARCHITECTURE.md §2g), kept free
 * of React so the model menu (`ProviderSelect`) and the Settings card apply
 * exactly the same logic — and so they can be unit tested.
 */
import {
  MODEL_CATEGORIES,
  modelCategoryOf,
  type ModelCategory,
  type ModelFavorites,
  type ModelSelections,
} from "@creator-hub/shared-types";

/** The fields of a catalog model (`GET /ai/models`) these rules read. */
export interface CatalogModel {
  modelId: string;
  taskType: string;
  isActive: boolean;
}

/**
 * One entry per `modelId` — the same model can be listed by more than one
 * provider. An active entry wins; the list keeps first-seen order.
 */
export function dedupeModels<T extends CatalogModel>(
  models: readonly T[],
): T[] {
  const seen = new Map<string, T>();
  for (const model of models) {
    const existing = seen.get(model.modelId);
    if (!existing || (model.isActive && !existing.isActive)) {
      seen.set(model.modelId, model);
    }
  }
  return Array.from(seen.values());
}

export interface MenuModels<T> {
  /** The models to list, in catalog order. */
  models: T[];
  /**
   * Categories whose chosen models are all missing here (switched off by an
   * admin, or not suitable for this tool, e.g. no vision model): these list
   * every model instead, so a tool is never left without one.
   */
  fallback: ModelCategory[];
}

/**
 * The models a tool's menu lists: per category, the user's chosen ones — or
 * all of them when the category isn't customized. Models outside the three
 * categories are always kept.
 */
export function applyModelSelections<T extends CatalogModel>(
  models: readonly T[],
  selections: ModelSelections,
): MenuModels<T> {
  const chosen = new Map<ModelCategory, Set<string>>();
  for (const category of MODEL_CATEGORIES) {
    const ids = selections[category];
    if (ids) chosen.set(category, new Set(ids));
  }

  const isChosen = (model: T, category: ModelCategory | null) => {
    const ids = category ? chosen.get(category) : undefined;
    return !ids || ids.has(model.modelId);
  };

  const present = new Set<ModelCategory>();
  const kept = new Set<ModelCategory>();
  for (const model of models) {
    const category = modelCategoryOf(model.taskType);
    if (!category) continue;
    present.add(category);
    if (isChosen(model, category)) kept.add(category);
  }
  const fallback = MODEL_CATEGORIES.filter(
    (c) => present.has(c) && !kept.has(c),
  );

  return {
    models: models.filter((model) => {
      const category = modelCategoryOf(model.taskType);
      return (
        isChosen(model, category) ||
        (category !== null && fallback.includes(category))
      );
    }),
    fallback,
  };
}

/**
 * The menu with the user's favorites first (both parts keep catalog order).
 * A favorite only counts in its own category, like the selections.
 */
export function favoritesFirst<T extends CatalogModel>(
  models: readonly T[],
  favorites: ModelFavorites,
): { models: T[]; favoriteIds: Set<string> } {
  const isFavorite = (model: T) => {
    const category = modelCategoryOf(model.taskType);
    return category !== null && favorites[category].includes(model.modelId);
  };
  const first = models.filter(isFavorite);
  return {
    models: [...first, ...models.filter((m) => !isFavorite(m))],
    favoriteIds: new Set(first.map((m) => m.modelId)),
  };
}

/** A category's favorites with one model added or taken out. */
export function toggleFavorite(
  favorites: readonly string[],
  modelId: string,
  favorite: boolean,
): string[] {
  const rest = favorites.filter((id) => id !== modelId);
  return favorite ? [...rest, modelId] : rest;
}

/**
 * The ids of a category the tools list (`categoryIds` = its active models,
 * in catalog order): the chosen ones, or all when none is chosen or none of
 * the chosen ones is active — the same rule as the menu.
 */
export function effectiveSelection(
  categoryIds: readonly string[],
  selection: readonly string[] | null,
): string[] {
  if (!selection) return [...categoryIds];
  const chosen = new Set(selection);
  const active = categoryIds.filter((id) => chosen.has(id));
  return active.length > 0 ? active : [...categoryIds];
}

/**
 * The category's new selection after including or leaving out one model.
 *
 * - Every active model included → `null` ("all models", so models added
 *   later show up too).
 * - Chosen models that are switched off right now are kept, so they come
 *   back when an admin turns them on again.
 * - Leaving out the last model isn't possible: the selection is returned
 *   unchanged (a tool always needs a model).
 */
export function toggleModelSelection(
  categoryIds: readonly string[],
  selection: readonly string[] | null,
  modelId: string,
  include: boolean,
): string[] | null {
  const current = new Set(effectiveSelection(categoryIds, selection));
  if (include) current.add(modelId);
  else current.delete(modelId);

  if (current.size === 0) return selection ? [...selection] : null;
  if (categoryIds.every((id) => current.has(id))) return null;

  const activeIds = new Set(categoryIds);
  const inactive = (selection ?? []).filter((id) => !activeIds.has(id));
  return [...categoryIds.filter((id) => current.has(id)), ...inactive];
}

/** Same selections (order included)? Cheap check before saving. */
export function sameSelections(
  a: ModelSelections,
  b: ModelSelections,
): boolean {
  return MODEL_CATEGORIES.every((category) => {
    const x = a[category];
    const y = b[category];
    if (x === null || y === null) return x === y;
    return x.length === y.length && x.every((id, i) => id === y[i]);
  });
}

/** Same favorites (order included)? */
export function sameFavorites(a: ModelFavorites, b: ModelFavorites): boolean {
  return MODEL_CATEGORIES.every(
    (category) =>
      a[category].length === b[category].length &&
      a[category].every((id, i) => id === b[category][i]),
  );
}
