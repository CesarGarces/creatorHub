// ============================================================
// Token-bucket rate limiter (in-memory, O(1) per check).
//
// Used for admission control (joins per IP, joins per process) and
// per-connection command rates. Memory is bounded: when the key count
// passes `maxKeys`, buckets that have refilled completely (idle keys,
// indistinguishable from a fresh bucket) are dropped.
// ============================================================

export interface TokenBucketConfig {
  /** Burst size. */
  capacity: number;
  /** Sustained rate. */
  refillPerSecond: number;
}

export type RateDecision =
  | { allowed: true }
  | { allowed: false; retryAfterMs: number };

export interface RateLimiter {
  take(key: string, cost?: number): RateDecision;
  size(): number;
  prune(): void;
}

export function createRateLimiter(
  config: TokenBucketConfig & { now?: () => number; maxKeys?: number },
): RateLimiter {
  const now = config.now ?? (() => Date.now());
  const maxKeys = config.maxKeys ?? 100_000;
  const perMs = config.refillPerSecond / 1000;
  const buckets = new Map<string, { tokens: number; at: number }>();

  const level = (b: { tokens: number; at: number }, t: number) =>
    Math.min(config.capacity, b.tokens + (t - b.at) * perMs);

  const prune = () => {
    const t = now();
    for (const [key, b] of buckets) {
      if (level(b, t) >= config.capacity) buckets.delete(key);
    }
  };

  return {
    take(key, cost = 1) {
      const t = now();
      let bucket = buckets.get(key);
      if (!bucket) {
        if (buckets.size >= maxKeys) prune();
        bucket = { tokens: config.capacity, at: t };
        buckets.set(key, bucket);
      }
      bucket.tokens = level(bucket, t);
      bucket.at = t;
      if (bucket.tokens >= cost) {
        bucket.tokens -= cost;
        return { allowed: true };
      }
      const missing = cost - bucket.tokens;
      return {
        allowed: false,
        retryAfterMs: perMs > 0 ? Math.ceil(missing / perMs) : 60_000,
      };
    },
    size: () => buckets.size,
    prune,
  };
}
