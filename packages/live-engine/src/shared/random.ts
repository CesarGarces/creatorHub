// ============================================================
// Randomness seam. The state machine never calls Math.random or
// crypto directly: it receives a RandomSource, so
//   - the server injects a CSPRNG (crypto.randomInt, unbiased);
//   - tests and replays inject a seeded PRNG (fully reproducible).
// ============================================================

export interface RandomSource {
  /** Uniform integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
  /** Uniform float in [0, 1). */
  float(): number;
}

/**
 * Deterministic PRNG (mulberry32). NOT for production outcomes — it
 * exists for tests, simulations and replaying a recorded session.
 */
export function createSeededRandom(seed: number): RandomSource {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    float: next,
    int: (maxExclusive) => Math.floor(next() * maxExclusive),
  };
}
