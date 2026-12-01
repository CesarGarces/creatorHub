import { Injectable } from "@nestjs/common";
import { prisma, type Prisma } from "@creator-hub/database";
import {
  MODEL_CATEGORIES,
  MODEL_CATEGORY_TASK_TYPES,
  defaultModelFavorites,
  defaultModelSelections,
  hasNoModelFavorites,
  isDefaultModelSelections,
  modelCategoryOf,
  normalizeModelFavorites,
  normalizeModelSelections,
  type ModelCategory,
  type ModelFavorites,
  type ModelSelections,
  type UserModelPreferences,
} from "@creator-hub/shared-types";

type IdLists = Partial<Record<ModelCategory, string[] | null>>;

/** Body of a save: favorites left out = keep the saved ones. */
export interface SaveModelPreferences {
  selections: IdLists;
  favorites?: IdLists;
}

/**
 * The models each user keeps in their tools' model menu, and their
 * favorites (first in the menu), per category (Settings → AI models;
 * ARCHITECTURE.md §2g).
 *
 * One `UserModelPreferences` row per user, created on the first change and
 * removed when every category is back on "all models" with no favorites.
 * Reads go through `normalizeModelSelections()` / `normalizeModelFavorites()`;
 * writes also drop ids that aren't a model of that category, so the lists
 * can't fill up with typos or stale ids.
 *
 * Whether a model is *active* is checked when the menu is built, not here:
 * a model an admin switches off for a while stays in the user's lists and
 * comes back with it.
 */
@Injectable()
export class ModelPreferencesService {
  async getPreferences(userId: string): Promise<UserModelPreferences> {
    const row = await prisma.userModelPreferences.findUnique({
      where: { userId },
      select: { selections: true, favorites: true, updatedAt: true },
    });
    if (!row) return this.defaultPreferences();
    return {
      selections: normalizeModelSelections(row.selections),
      favorites: normalizeModelFavorites(row.favorites),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async savePreferences(
    userId: string,
    input: SaveModelPreferences,
  ): Promise<UserModelPreferences> {
    const requestedFavorites =
      input.favorites === undefined
        ? await this.savedFavorites(userId)
        : normalizeModelFavorites(input.favorites);
    const { selections, favorites } = await this.knownModelsOnly(
      normalizeModelSelections(input.selections),
      requestedFavorites,
    );
    if (
      isDefaultModelSelections(selections) &&
      hasNoModelFavorites(favorites)
    ) {
      return this.resetPreferences(userId);
    }

    // Plain JSON: `{ text, image, video }` with id lists (or null).
    const data = {
      selections: { ...selections } as Prisma.InputJsonObject,
      favorites: { ...favorites } as Prisma.InputJsonObject,
    };
    const row = await prisma.userModelPreferences.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
      select: { updatedAt: true },
    });
    return { selections, favorites, updatedAt: row.updatedAt.toISOString() };
  }

  /** Every category back to "all models", no favorites (row removed). */
  async resetPreferences(userId: string): Promise<UserModelPreferences> {
    await prisma.userModelPreferences.deleteMany({ where: { userId } });
    return this.defaultPreferences();
  }

  private async savedFavorites(userId: string): Promise<ModelFavorites> {
    const row = await prisma.userModelPreferences.findUnique({
      where: { userId },
      select: { favorites: true },
    });
    return normalizeModelFavorites(row?.favorites);
  }

  /**
   * Keeps, per category, only ids of existing models of that category's
   * task type (in the order given). A selection left empty becomes `null`.
   */
  private async knownModelsOnly(
    selections: ModelSelections,
    favorites: ModelFavorites,
  ): Promise<{ selections: ModelSelections; favorites: ModelFavorites }> {
    const requested = MODEL_CATEGORIES.flatMap((c) => [
      ...(selections[c] ?? []),
      ...favorites[c],
    ]);
    if (requested.length === 0) return { selections, favorites };

    const models = await prisma.modelMetadata.findMany({
      where: {
        modelId: { in: Array.from(new Set(requested)) },
        taskType: { in: Object.values(MODEL_CATEGORY_TASK_TYPES) },
      },
      select: { modelId: true, taskType: true },
    });
    const known = new Set(
      models.map((m) => `${modelCategoryOf(m.taskType)}:${m.modelId}`),
    );
    const isKnown = (category: ModelCategory) => (id: string) =>
      known.has(`${category}:${id}`);

    const keptSelections = defaultModelSelections();
    const keptFavorites = defaultModelFavorites();
    for (const category of MODEL_CATEGORIES) {
      const ids = (selections[category] ?? []).filter(isKnown(category));
      keptSelections[category] = ids.length > 0 ? ids : null;
      keptFavorites[category] = favorites[category].filter(isKnown(category));
    }
    return { selections: keptSelections, favorites: keptFavorites };
  }

  private defaultPreferences(): UserModelPreferences {
    return {
      selections: defaultModelSelections(),
      favorites: defaultModelFavorites(),
      updatedAt: null,
    };
  }
}
