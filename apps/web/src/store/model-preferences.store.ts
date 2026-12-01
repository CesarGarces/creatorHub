import { create } from "zustand";
import {
  defaultModelFavorites,
  defaultModelSelections,
  hasNoModelFavorites,
  normalizeModelFavorites,
  normalizeModelSelections,
  type ModelCategory,
  type ModelFavorites,
  type ModelSelections,
  type UserModelPreferences,
} from "@creator-hub/shared-types";
import api from "@/lib/api";
import {
  sameFavorites,
  sameSelections,
  toggleFavorite,
} from "@/lib/model-preferences";

const ENDPOINT = "/user/model-preferences";

/**
 * "My models": the models the user keeps in the tools' model menu, and their
 * favorites (first in the menu), per category (Settings → AI models,
 * ARCHITECTURE.md §2g).
 *
 * Loaded once per signed-in user and shared by every `ProviderSelect` on
 * the page. Changes are optimistic — menus update at once — and saved in
 * the background through a serial queue: one request at a time, each
 * sending the latest state (quick toggles collapse into one save; a reset
 * can't be overtaken by an older save). A failed save puts back the last
 * saved state (unless newer changes are waiting) and bumps `saveErrors`,
 * which Settings turns into a toast.
 *
 * If loading fails the user gets every model (the default): the tools keep
 * working, only the personal filter is missing.
 */
interface ModelPreferencesState {
  selections: ModelSelections;
  favorites: ModelFavorites;
  /** Last selections the API confirmed (what a failed save reverts to). */
  saved: ModelSelections;
  /** Last favorites the API confirmed. */
  savedFavorites: ModelFavorites;
  /** The state is the user's (or the fallback after a failed load). */
  isHydrated: boolean;
  /** User the state belongs to (null = not loaded / signed out). */
  ownerId: string | null;
  isSaving: boolean;
  /** Failed saves so far; watch it to tell the user. */
  saveErrors: number;

  /**
   * Loads the user's preferences once; later calls are no-ops unless
   * `refresh` (Settings) asks for the latest saved version.
   */
  load: (
    userId: string | null | undefined,
    options?: { refresh?: boolean },
  ) => Promise<void>;
  /**
   * One category's model ids, or `null` for "all models". Favorites of the
   * category that are left out stop being favorites.
   */
  setSelection: (category: ModelCategory, ids: string[] | null) => void;
  /** Marks a model of a category as favorite (or not). */
  setFavorite: (
    category: ModelCategory,
    modelId: string,
    favorite: boolean,
  ) => void;
  /** Every category back to "all models" (favorites are kept). */
  reset: () => Promise<void>;
}

interface Snapshot {
  selections: ModelSelections;
  favorites: ModelFavorites;
}

export const useModelPreferencesStore = create<ModelPreferencesState>()((
  set,
  get,
) => {
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (task: () => Promise<void>) =>
    (queue = queue.then(task, task));

  /** The running request of `load`, per user (several menus share it). */
  let loading: { ownerId: string; promise: Promise<void> } | null = null;

  const current = (): Snapshot => ({
    selections: get().selections,
    favorites: get().favorites,
  });
  const isSaved = (s: Snapshot) =>
    sameSelections(s.selections, get().saved) &&
    sameFavorites(s.favorites, get().savedFavorites);
  const isCurrent = (s: Snapshot) =>
    sameSelections(s.selections, get().selections) &&
    sameFavorites(s.favorites, get().favorites);

  const failed = (sent: Snapshot) => {
    // Newer changes are queued: they get their own save attempt.
    if (isCurrent(sent)) {
      set({ selections: get().saved, favorites: get().savedFavorites });
    }
    set((s) => ({ saveErrors: s.saveErrors + 1 }));
  };

  const write = async (sent: Snapshot, request: () => Promise<unknown>) => {
    set({ isSaving: true });
    try {
      await request();
      set({ saved: sent.selections, savedFavorites: sent.favorites });
    } catch {
      failed(sent);
    } finally {
      set({ isSaving: false });
    }
  };

  /** Saves the latest state, if it isn't saved already. */
  async function sync() {
    const sent = current();
    if (isSaved(sent)) return;
    await write(sent, () => api.put(ENDPOINT, sent));
  }

  /** Shows `next` now and queues saving it. */
  const update = (next: Snapshot) => {
    if (isCurrent(next)) return;
    set(next);
    void enqueue(sync);
  };

  async function fetchPreferences(ownerId: string) {
    try {
      const body = await api.get<Partial<UserModelPreferences>>(ENDPOINT);
      const selections = normalizeModelSelections(body?.selections);
      const favorites = normalizeModelFavorites(body?.favorites);
      const state = get();
      if (state.ownerId !== ownerId) return; // signed out/in meanwhile
      // Local changes not saved yet win; their save is on its way.
      if (state.isSaving || !isSaved(current())) {
        set({ isHydrated: true });
        return;
      }
      set({
        selections,
        favorites,
        saved: selections,
        savedFavorites: favorites,
        isHydrated: true,
      });
    } catch {
      // Offline or an older API: every model stays available.
      if (get().ownerId === ownerId) set({ isHydrated: true });
    }
  }

  return {
    selections: defaultModelSelections(),
    favorites: defaultModelFavorites(),
    saved: defaultModelSelections(),
    savedFavorites: defaultModelFavorites(),
    isHydrated: false,
    ownerId: null,
    isSaving: false,
    saveErrors: 0,

    load: (userId, options) => {
      const ownerId = userId ?? null;
      if (get().ownerId !== ownerId) {
        loading = null;
        set({
          ownerId,
          selections: defaultModelSelections(),
          favorites: defaultModelFavorites(),
          saved: defaultModelSelections(),
          savedFavorites: defaultModelFavorites(),
          isHydrated: false,
        });
      }
      if (!ownerId) return Promise.resolve();
      if (loading?.ownerId === ownerId) return loading.promise;
      if (get().isHydrated && !options?.refresh) return Promise.resolve();

      const promise = fetchPreferences(ownerId).finally(() => {
        if (loading?.promise === promise) loading = null;
      });
      loading = { ownerId, promise };
      return promise;
    },

    setSelection: (category, ids) => {
      const selections = normalizeModelSelections({
        ...get().selections,
        [category]: ids,
      });
      const kept = selections[category];
      const favorites = kept
        ? {
            ...get().favorites,
            [category]: get().favorites[category].filter((id) =>
              kept.includes(id),
            ),
          }
        : get().favorites;
      update({ selections, favorites });
    },

    setFavorite: (category, modelId, favorite) =>
      update({
        selections: get().selections,
        favorites: {
          ...get().favorites,
          [category]: toggleFavorite(
            get().favorites[category],
            modelId,
            favorite,
          ),
        },
      }),

    reset: () => {
      const next = {
        selections: defaultModelSelections(),
        favorites: get().favorites,
      };
      set(next);
      // Nothing left to keep: DELETE removes the saved row.
      return enqueue(() =>
        write(next, () =>
          hasNoModelFavorites(next.favorites)
            ? api.delete(ENDPOINT)
            : api.put(ENDPOINT, next),
        ),
      );
    },
  };
});
