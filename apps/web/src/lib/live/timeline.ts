/**
 * Shared spin timeline for sound and effects (ARCHITECTURE.md §14j).
 *
 * The last stretch of a spin is the dramatic part: the wheel crawls and
 * ticks get rare. From this share of the spin on, the wheel zooms in and
 * its halo pulses (RouletteWheel) while the suspense drums and riser play
 * (useSpinStartSound) — one constant, so picture and sound start together.
 */
export const SUSPENSE_FROM = 0.72;
