import { create } from "zustand";
import {
  IMAGE_EDIT_STRENGTH,
  type SavedHeldAsset,
} from "@creator-hub/shared-types";
import { newWorkflowId } from "@/lib/thumbnail/hold-api";
import {
  pruneVariations,
  type Variation,
  type VariationSourceKind,
} from "@/lib/thumbnail/variation-tree";

export type { Variation, VariationSourceKind, SavedHeldAsset };

export type GenerationStatus =
  | "IDLE"
  | "GENERATING"
  | "REVEALING"
  | "READY"
  | "FAILED";

/** Most variations kept in the session history. */
export const MAX_VARIATIONS = 30;

/**
 * The image the next generation starts from (image-to-image):
 *  - a variation from the history (the result is linked to it);
 *  - an uploaded / URL reference image (the result starts a new root);
 *  - a saved asset (e.g. keep iterating after "Save asset").
 */
export type EditSource =
  | { kind: "variation"; variationId: string }
  | { kind: "upload" | "url"; url: string }
  | { kind: "asset"; assetId: string; url: string };

/** What was requested, so the result can be placed in the history. */
export interface PendingGeneration {
  parentId: string | null;
  sourceKind: VariationSourceKind;
  prompt: string;
  modelId: string | null;
  width: number;
  height: number;
}

// ─── Base State (reusable for ANY tool) ──────────────────────────────────────
export interface BaseGenerationState {
  status: GenerationStatus;
  jobId: string | null;
  toolId: string | null;
  resultUrl: string | null;
  resultId: string | null;
  error: string | null;
  /**
   * Session history, newest first. Survives new generations. Every entry
   * is a temporary held image (not an asset) until it is saved.
   */
  variations: Variation[];
  /** Generation session the held variations belong to (server side). */
  workflowId: string;
  /** The asset saved from this session ("Save asset"), shown on the canvas. */
  savedAsset: SavedHeldAsset | null;
  /** Variation shown on the canvas. */
  activeVariationId: string | null;
  pending: PendingGeneration | null;
  nextVariationNumber: number;

  startGeneration: (
    toolId: string,
    jobId: string,
    pending?: PendingGeneration,
  ) => void;
  setRevealing: (url: string, id: string) => void;
  setReady: () => void;
  setFailed: (error: string) => void;
  /** Clears the current job/result. The variation history is kept. */
  reset: () => void;
  resetForm: () => void;
  /** Clears everything, history included. */
  resetAll: () => void;
  addVariation: (
    url: string,
    imageId: string,
    meta?: Partial<Omit<Variation, "id" | "url" | "imageId" | "number">>,
  ) => void;
  /** Shows a variation on the canvas; by default also edits from it. */
  selectVariation: (id: string, options?: { edit?: boolean }) => void;
  clearVariations: () => void;
  /**
   * "Save asset" succeeded: the chosen image is now an asset and the rest of
   * the session was discarded server-side. Starts a new session.
   */
  completeSave: (asset: SavedHeldAsset) => void;
  /**
   * The held session was discarded (leave anyway / clear history): forget
   * its variations and start a new session.
   */
  discardHold: () => void;
}

// ─── Thumbnail-specific form state ───────────────────────────────────────────
export interface ThumbnailFormState {
  prompt: string;
  negativePrompt: string;
  style: string;
  aiProvider: string;
  providerSlug: string;
  width: number;
  height: number;
  /** Source for the next generation (image-to-image), or null. */
  editSource: EditSource | null;
  /** Denoising strength for img2img models. */
  strength: number;

  setPrompt: (prompt: string) => void;
  setNegativePrompt: (prompt: string) => void;
  setStyle: (style: string) => void;
  setAiProvider: (provider: string) => void;
  setProviderSlug: (slug: string) => void;
  setDimensions: (width: number, height: number) => void;
  setStrength: (strength: number) => void;
  /** Uses an uploaded / URL image as the reference for the next generation. */
  setReferenceImage: (url: string, kind?: "upload" | "url") => void;
  /** Continues editing from the variation on the canvas. */
  editActiveVariation: () => void;
  /** Continues editing from the asset just saved (in a new session). */
  editSavedAsset: () => void;
  /** Back to text-to-image for the next generation. */
  clearEditSource: () => void;
  /**
   * "Generar nuevo": clears the canvas, the edit source and the prompt so the
   * next generation starts from scratch. The variation history is kept, so
   * the user can still go back to earlier results.
   */
  startFresh: () => void;
}

// ─── Combined store type ─────────────────────────────────────────────────────
export type GenerationStore = BaseGenerationState & ThumbnailFormState;

const FORM_DEFAULTS = {
  prompt: "",
  negativePrompt: "",
  style: "bold",
  aiProvider: "",
  providerSlug: "",
  width: 1280,
  height: 720,
  editSource: null,
  strength: IMAGE_EDIT_STRENGTH.default,
} satisfies Partial<ThumbnailFormState>;

const JOB_DEFAULTS = {
  status: "IDLE" as GenerationStatus,
  resultUrl: null,
  resultId: null,
  error: null,
  jobId: null,
  toolId: null,
  pending: null,
} satisfies Partial<BaseGenerationState>;

const isBusy = (status: GenerationStatus) =>
  status === "GENERATING" || status === "REVEALING";

export const useGenerationStore = create<GenerationStore>()((set, get) => ({
  // Base state
  ...JOB_DEFAULTS,
  variations: [],
  activeVariationId: null,
  nextVariationNumber: 1,
  workflowId: newWorkflowId(),
  savedAsset: null,

  // Thumbnail form state
  ...FORM_DEFAULTS,

  // Thumbnail form setters
  setPrompt: (prompt) => set({ prompt }),
  setNegativePrompt: (negativePrompt) => set({ negativePrompt }),
  setStyle: (style) => set({ style }),
  setAiProvider: (aiProvider) => set({ aiProvider }),
  setProviderSlug: (providerSlug) => set({ providerSlug }),
  setDimensions: (width, height) => set({ width, height }),
  setStrength: (strength) => set({ strength }),

  setReferenceImage: (url, kind = "upload") =>
    set({ editSource: { kind, url } }),

  editActiveVariation: () => {
    const { activeVariationId, variations } = get();
    const active = variations.find((v) => v.id === activeVariationId);
    if (!active) return;
    set({
      editSource: { kind: "variation", variationId: active.id },
      width: active.width,
      height: active.height,
    });
  },

  editSavedAsset: () => {
    const { savedAsset } = get();
    if (!savedAsset) return;
    set({
      editSource: {
        kind: "asset",
        assetId: savedAsset.id,
        url: savedAsset.url,
      },
      width: savedAsset.width,
      height: savedAsset.height,
    });
  },

  clearEditSource: () => set({ editSource: null }),

  startFresh: () => {
    if (isBusy(get().status)) return;
    set({
      ...JOB_DEFAULTS,
      activeVariationId: null,
      editSource: null,
      savedAsset: null,
      prompt: "",
      negativePrompt: "",
    });
  },

  // Base actions
  startGeneration: (toolId, jobId, pending) => {
    set({
      status: "GENERATING",
      resultUrl: null,
      resultId: null,
      error: null,
      jobId,
      toolId,
      pending: pending ?? null,
      // The canvas moves on to the new result.
      savedAsset: null,
    });
  },

  setRevealing: (url: string, id: string) => {
    set({ status: "REVEALING", resultUrl: url, resultId: id });
  },

  setReady: () => {
    const { resultUrl, resultId, pending, variations, editSource } = get();
    if (!resultUrl) return;

    const id = resultId || resultUrl;
    const existing = variations.find((v) => v.id === id || v.url === resultUrl);

    if (existing) {
      set({ status: "READY", activeVariationId: existing.id, pending: null });
      return;
    }

    get().addVariation(resultUrl, resultId || "", {
      parentId: pending?.parentId ?? null,
      sourceKind: pending?.sourceKind ?? "text",
      prompt: pending?.prompt ?? get().prompt,
      modelId: pending?.modelId ?? (get().aiProvider || null),
      width: pending?.width ?? get().width,
      height: pending?.height ?? get().height,
    });

    // Editing a variation continues the chain: the new child becomes the
    // source of the next edit. A reference image stays the source so the
    // user can keep trying variations of it.
    const continueChain =
      pending?.sourceKind === "variation" && editSource?.kind === "variation";

    set({
      status: "READY",
      activeVariationId: id,
      pending: null,
      ...(continueChain && {
        editSource: { kind: "variation" as const, variationId: id },
      }),
    });
  },

  setFailed: (error: string) => {
    set({ status: "FAILED", error, pending: null });
  },

  addVariation: (url, imageId, meta = {}) => {
    set((state) => {
      const id = imageId || url;
      if (state.variations.some((v) => v.id === id || v.url === url)) {
        return state;
      }
      const variation: Variation = {
        id,
        url,
        imageId,
        parentId: meta.parentId ?? null,
        prompt: meta.prompt ?? state.prompt,
        modelId: meta.modelId ?? null,
        sourceKind: meta.sourceKind ?? "text",
        width: meta.width ?? state.width,
        height: meta.height ?? state.height,
        createdAt: meta.createdAt ?? Date.now(),
        number: state.nextVariationNumber,
      };
      const editingId =
        state.editSource?.kind === "variation"
          ? state.editSource.variationId
          : null;
      return {
        variations: pruneVariations(
          [variation, ...state.variations],
          MAX_VARIATIONS,
          [variation.id, state.activeVariationId, editingId],
        ),
        nextVariationNumber: state.nextVariationNumber + 1,
      };
    });
  },

  selectVariation: (id, options) => {
    const state = get();
    if (isBusy(state.status)) return;
    const variation = state.variations.find((v) => v.id === id);
    if (!variation) return;
    const edit = options?.edit ?? true;
    set({
      status: "READY",
      resultUrl: variation.url,
      resultId: variation.imageId,
      error: null,
      activeVariationId: variation.id,
      ...(edit && {
        editSource: { kind: "variation" as const, variationId: variation.id },
        // Keep the source's framing so the edit preserves the composition.
        width: variation.width,
        height: variation.height,
      }),
    });
  },

  clearVariations: () => {
    set((state) => ({
      variations: [],
      activeVariationId: null,
      nextVariationNumber: 1,
      editSource:
        state.editSource?.kind === "variation" ? null : state.editSource,
    }));
  },

  completeSave: (asset) => {
    set((state) => ({
      ...JOB_DEFAULTS,
      status: "READY",
      resultUrl: asset.url,
      resultId: asset.id,
      savedAsset: asset,
      variations: [],
      activeVariationId: null,
      nextVariationNumber: 1,
      workflowId: newWorkflowId(),
      // Held variations are gone; a reference image can be sent again.
      editSource:
        state.editSource?.kind === "upload" || state.editSource?.kind === "url"
          ? state.editSource
          : null,
    }));
  },

  discardHold: () => {
    set((state) => ({
      ...JOB_DEFAULTS,
      variations: [],
      activeVariationId: null,
      nextVariationNumber: 1,
      workflowId: newWorkflowId(),
      savedAsset: null,
      editSource:
        state.editSource?.kind === "variation" ? null : state.editSource,
    }));
  },

  reset: () => {
    set({ ...JOB_DEFAULTS });
  },

  resetForm: () => {
    set({ ...FORM_DEFAULTS });
  },

  resetAll: () => {
    set({
      ...JOB_DEFAULTS,
      ...FORM_DEFAULTS,
      variations: [],
      activeVariationId: null,
      nextVariationNumber: 1,
      workflowId: newWorkflowId(),
      savedAsset: null,
    });
  },
}));

/** The variation the next generation edits, if the source is a variation. */
export function selectEditSourceVariation(
  state: Pick<GenerationStore, "editSource" | "variations">,
): Variation | null {
  const source = state.editSource;
  if (source?.kind !== "variation") return null;
  return state.variations.find((v) => v.id === source.variationId) ?? null;
}

/**
 * Whether leaving now would lose unsaved work: held variations that weren't
 * saved, or a generation still running (its result will be held too).
 */
export function selectHasUnsavedHold(
  state: Pick<GenerationStore, "variations" | "status">,
): boolean {
  return (
    state.variations.length > 0 ||
    state.status === "GENERATING" ||
    state.status === "REVEALING"
  );
}
