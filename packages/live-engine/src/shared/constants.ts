// ============================================================
// LIVE ENGINE — Limits and timings.
//
// Everything here is browser-safe: the web app imports the same
// numbers through `@creator-hub/live-engine/client`, so the host's
// configuration form and the server can never disagree on a limit.
// ============================================================

/**
 * Roulette shape limits.
 *
 * The product has "no fixed cap" on slots — a creator can add 100+
 * options with the `+` button. `MAX_SEGMENTS` is a safety ceiling
 * against abusive payloads (memory, snapshot size), not a product
 * limit: at 1,000 segments each one is 0.36° wide and labels are
 * already hidden by the layout.
 */
export const ROULETTE_LIMITS = {
  MIN_SEGMENTS: 2,
  MAX_SEGMENTS: 1000,
  MAX_LABEL_LENGTH: 80,
  MAX_TITLE_LENGTH: 80,
  /** Validation errors reported at once (a 1,000-slot form stays cheap). */
  MAX_REPORTED_ERRORS: 25,
} as const;

/** Spin animation bounds (ms). Host-configurable inside this range. */
export const SPIN_TIMING = {
  DEFAULT_DURATION_MS: 6000,
  MIN_DURATION_MS: 2000,
  MAX_DURATION_MS: 20000,
  /**
   * Delay between the server accepting a spin and the wheel starting
   * to move. Every client receives the plan before `startsAt` (as long
   * as its latency is below this), so all wheels start on the same
   * server-clock instant. Late clients simply join mid-animation.
   */
  LEAD_IN_MS: 500,
  MIN_TURNS: 5,
  MAX_TURNS: 8,
  /**
   * Landing point inside the winning segment, as a fraction of its
   * width. Never on a border: the pointer is unambiguous for everyone.
   */
  MIN_LANDING_FRACTION: 0.15,
  MAX_LANDING_FRACTION: 0.85,
} as const;

/** Viewer display name bounds (code points, after sanitizing). */
export const PARTICIPANT_NAME_LIMITS = {
  MIN_LENGTH: 1,
  MAX_LENGTH: 32,
} as const;

/** Identifier of the easing curve — part of the wire contract. */
export const SPIN_EASING = "ease-out-quart" as const;
export type SpinEasing = typeof SPIN_EASING;
