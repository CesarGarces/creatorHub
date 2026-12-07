// ============================================================
// Client clock synchronization (NTP-style, browser-safe).
//
// Spin plans are expressed in SERVER time. Each client estimates
// offset = serverTime − local midpoint over a few `live:time` round
// trips and keeps the sample with the lowest RTT (least queuing noise).
// Typical error is RTT/2 of the best sample — a few ms on a decent
// connection, invisible in a 6 s spin.
// ============================================================

export interface ClockSample {
  /** Local time when the request left. */
  t0: number;
  /** Server time in the ack. */
  serverTime: number;
  /** Local time when the ack arrived. */
  t1: number;
}

export interface ClockSync {
  addSample(sample: ClockSample): void;
  /** serverTime ≈ localTime + offset. 0 until the first sample. */
  offset(): number;
  /** Round-trip time of the sample in use (Infinity without samples). */
  bestRtt(): number;
  serverNow(localNow?: number): number;
  sampleCount(): number;
}

export function createClockSync(
  options: { maxSamples?: number; now?: () => number } = {},
): ClockSync {
  const maxSamples = options.maxSamples ?? 8;
  const now = options.now ?? (() => Date.now());
  const samples: Array<{ rtt: number; offset: number }> = [];
  let best: { rtt: number; offset: number } | null = null;

  return {
    addSample({ t0, serverTime, t1 }) {
      const rtt = t1 - t0;
      if (!Number.isFinite(rtt) || rtt < 0 || !Number.isFinite(serverTime)) {
        return;
      }
      samples.push({ rtt, offset: serverTime - (t0 + t1) / 2 });
      if (samples.length > maxSamples) samples.shift();
      best = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    },
    offset: () => best?.offset ?? 0,
    bestRtt: () => best?.rtt ?? Number.POSITIVE_INFINITY,
    serverNow(localNow = now()) {
      return localNow + (best?.offset ?? 0);
    },
    sampleCount: () => samples.length,
  };
}
