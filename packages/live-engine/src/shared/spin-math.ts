// ============================================================
// Spin geometry and timing — the contract that keeps every screen
// in sync without drift.
//
// Geometry
//   The pointer is fixed at 12 o'clock. Segment i covers wheel angles
//   [i·s, (i+1)·s) clockwise from the wheel's zero mark (s = 360/n).
//   Rotating the wheel clockwise by θ puts wheel angle a under the
//   pointer when a ≡ −θ (mod 360).
//
// Timing
//   The server draws ONE SpinPlan (winner, landing point, turns,
//   startsAt, duration). Clients never simulate physics: they render
//   rotationAt(plan, serverNow) — a pure function of the plan and the
//   server clock. Two screens with the same plan and the same server
//   time draw the same angle, whenever they joined; a viewer who opens
//   the link mid-spin jumps straight to the right frame.
// ============================================================

import { SPIN_EASING, SPIN_TIMING, type SpinEasing } from "./constants";
import type { RandomSource } from "./random";

export interface SpinPlan {
  spinId: string;
  /** Config the plan was drawn for (a stale plan never renders on a new wheel). */
  configVersion: number;
  segmentCount: number;
  winningIndex: number;
  /** Wheel rotation (deg) when the spin starts — the previous rest angle. */
  fromRotation: number;
  /** Wheel rotation (deg) at rest; always > fromRotation (clockwise). */
  toRotation: number;
  /** Server epoch ms at which the wheel starts moving. */
  startsAt: number;
  durationMs: number;
  easing: SpinEasing;
}

/** Degrees in [0, 360). Never returns -0 (`+ 0` turns -0 into 0). */
export function normalizeDegrees(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r + 0;
}

export function segmentAngle(segmentCount: number): number {
  return 360 / segmentCount;
}

/** Segment under the pointer for a wheel rotation. */
export function segmentIndexAtRotation(
  rotation: number,
  segmentCount: number,
): number {
  const wheelAngle = normalizeDegrees(-normalizeDegrees(rotation));
  const index = Math.floor(wheelAngle / segmentAngle(segmentCount));
  // 359.9999… can round up to n on some float paths.
  return Math.min(index, segmentCount - 1);
}

/**
 * Final rotation that lands `landingFraction` into `winningIndex`,
 * after `turns` full turns clockwise from `fromRotation`.
 */
export function landingRotation(params: {
  fromRotation: number;
  segmentCount: number;
  winningIndex: number;
  landingFraction: number;
  turns: number;
}): number {
  const { fromRotation, segmentCount, winningIndex, landingFraction, turns } =
    params;
  const wheelAngle =
    (winningIndex + landingFraction) * segmentAngle(segmentCount);
  const restAngle = normalizeDegrees(-wheelAngle);
  const delta = normalizeDegrees(restAngle - normalizeDegrees(fromRotation));
  return fromRotation + turns * 360 + delta;
}

/** Ease-out (quartic): fast start, long suspenseful slow-down, zero end speed. */
export function easeOutQuart(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u * u;
}

/** Linear progress 0..1 of a plan at a server time (clamped). */
export function spinProgress(plan: SpinPlan, serverNow: number): number {
  if (plan.durationMs <= 0) return 1;
  const t = (serverNow - plan.startsAt) / plan.durationMs;
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

/** Wheel rotation (deg) at a server time. Pure: same inputs, same frame. */
export function rotationAt(plan: SpinPlan, serverNow: number): number {
  const t = spinProgress(plan, serverNow);
  if (t === 1) return plan.toRotation;
  return (
    plan.fromRotation + (plan.toRotation - plan.fromRotation) * easeOutQuart(t)
  );
}

/**
 * Angular speed of the wheel at a server time, normalized to 0..1 (1 = the
 * launch speed). For ease-out-quart, d/dt [1 − (1 − t)^4] ∝ (1 − t)^3.
 * Drives sound (tick pitch) and effects (glow, blur) from the very curve
 * the wheel follows, so they slow down exactly with it.
 */
export function spinSpeed(plan: SpinPlan, serverNow: number): number {
  const t = spinProgress(plan, serverNow);
  if (serverNow < plan.startsAt || t >= 1) return 0;
  const u = 1 - t;
  return u * u * u;
}

export function spinEndsAt(plan: SpinPlan): number {
  return plan.startsAt + plan.durationMs;
}

/**
 * Draws a spin. Only the server calls this (with a CSPRNG); clients
 * receive the resulting plan.
 */
export function drawSpinPlan(
  random: RandomSource,
  params: {
    spinId: string;
    configVersion: number;
    segmentCount: number;
    fromRotation: number;
    startsAt: number;
    durationMs: number;
  },
): SpinPlan {
  const winningIndex = random.int(params.segmentCount);
  const landingFraction =
    SPIN_TIMING.MIN_LANDING_FRACTION +
    random.float() *
      (SPIN_TIMING.MAX_LANDING_FRACTION - SPIN_TIMING.MIN_LANDING_FRACTION);
  const turns =
    SPIN_TIMING.MIN_TURNS +
    random.int(SPIN_TIMING.MAX_TURNS - SPIN_TIMING.MIN_TURNS + 1);
  return {
    spinId: params.spinId,
    configVersion: params.configVersion,
    segmentCount: params.segmentCount,
    winningIndex,
    fromRotation: params.fromRotation,
    toRotation: landingRotation({
      fromRotation: params.fromRotation,
      segmentCount: params.segmentCount,
      winningIndex,
      landingFraction,
      turns,
    }),
    startsAt: params.startsAt,
    durationMs: params.durationMs,
    easing: SPIN_EASING,
  };
}
