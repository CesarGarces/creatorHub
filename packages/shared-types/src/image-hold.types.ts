// ─────────────────────────────────────────────────────────────────────────────
// Temporary "hold" for iterative image generation
//
// Results of a generation sequence (a "workflow") are kept as temporary
// held images — not assets — until the user saves the one they want. Saving
// promotes it to the assets library and discards the rest. Leaving without
// saving discards the whole workflow. Abandoned holds expire.
// ─────────────────────────────────────────────────────────────────────────────

/** Storage prefix of held (temporary) images. Safe for a lifecycle rule. */
export const HOLD_STORAGE_PREFIX = "holds";

/** Hours a held image lives when its workflow is abandoned. */
export const HOLD_DEFAULT_TTL_HOURS = 24;

/** Most held images one workflow may accumulate. */
export const HOLD_MAX_PER_WORKFLOW = 60;

/** Shape of a client-generated workflow id (UUID-like, URL-safe). */
export const HOLD_WORKFLOW_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export function isValidWorkflowId(value: unknown): value is string {
  return typeof value === "string" && HOLD_WORKFLOW_ID_PATTERN.test(value);
}

/** A saved (promoted) asset, as returned by "Save asset". */
export interface SavedHeldAsset {
  id: string;
  url: string;
  prompt: string;
  width: number;
  height: number;
}

export interface SaveHeldImageResponse {
  asset: SavedHeldAsset;
  /** Other held images of the workflow discarded with the save. */
  discarded: number;
}

export interface DiscardWorkflowResponse {
  discarded: number;
}

/** Result of a finished thumbnail job (job status + socket payload). */
export interface HeldImageResult {
  imageId: string;
  url: string;
  parentImageId: string | null;
  workflowId: string | null;
  /** True: a temporary held image, not yet an asset. */
  held: boolean;
}
