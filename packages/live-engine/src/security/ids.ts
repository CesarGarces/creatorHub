// ============================================================
// Server-side ids and randomness (node:crypto).
// ============================================================

import { randomBytes, randomInt } from "node:crypto";
import type { RandomSource } from "../shared/random";

/** URL-safe random id. 16 bytes = 128 bits: unguessable room ids. */
export function randomId(bytes = 16): string {
  return randomBytes(bytes).toString("base64url");
}

export function prefixedId(prefix: string, bytes = 12): string {
  return `${prefix}_${randomId(bytes)}`;
}

/**
 * CSPRNG for spin outcomes. `crypto.randomInt` uses rejection
 * sampling, so `int(n)` is exactly uniform (no modulo bias) — every
 * slot of a 7-slot or 1,000-slot wheel has the same odds.
 */
export const cryptoRandom: RandomSource = {
  int: (maxExclusive) => randomInt(maxExclusive),
  float: () => randomBytes(6).readUIntBE(0, 6) / 2 ** 48,
};
