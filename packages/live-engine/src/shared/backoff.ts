// ============================================================
// Reconnect backoff with full jitter (browser-safe).
//
// When a popular stream blips (network, deploy), thousands of viewers
// reconnect at once. Exponential backoff with FULL jitter spreads them
// uniformly over the window instead of in synchronized waves; a
// server hint (`retryAfterMs`, sent with RATE_LIMITED / OVERLOADED) is
// a floor.
// ============================================================

export interface BackoffOptions {
  baseMs?: number;
  maxMs?: number;
  random?: () => number;
  /** Server's retryAfterMs hint, if any. */
  retryAfterMs?: number;
}

export function reconnectDelay(
  attempt: number,
  options: BackoffOptions = {},
): number {
  const base = options.baseMs ?? 500;
  const cap = options.maxMs ?? 15_000;
  const random = options.random ?? Math.random;
  const ceiling = Math.min(cap, base * 2 ** Math.max(0, attempt));
  const jittered = Math.floor(random() * ceiling);
  const floor = options.retryAfterMs ?? 0;
  // Jitter above the floor too, or every hinted client returns at once.
  return floor > 0
    ? floor + Math.floor(random() * Math.max(base, floor))
    : jittered;
}
