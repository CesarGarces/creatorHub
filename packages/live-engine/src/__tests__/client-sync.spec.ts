import { describe, expect, it } from "vitest";
import { reconnectDelay } from "../shared/backoff";
import { createClockSync } from "../shared/clock-sync";
import {
  applyServerMessage,
  type ClientRoomState,
} from "../shared/client-state";
import {
  LIVE_WS_EVENTS,
  type LiveServerMessage,
  type RoomSnapshot,
} from "../shared/protocol";
import { createRateLimiter } from "../runtime/rate-limiter";
import { textConfig } from "./helpers/fixtures";

function snapshot(over: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    roomId: "r1",
    seq: 3,
    serverTime: 1000,
    phase: "IDLE",
    host: { displayName: "Ibai", avatarUrl: null, online: true },
    configVersion: 1,
    config: textConfig(4),
    rotation: 10,
    spin: null,
    lastResult: null,
    spinCount: 0,
    viewers: 5,
    closedReason: null,
    expiresAt: 99_999,
    you: { role: "viewer", viewerId: "v1", name: "Ana", viewerToken: "tok" },
    ...over,
  };
}

const snap = (s: RoomSnapshot): LiveServerMessage => ({
  event: LIVE_WS_EVENTS.SNAPSHOT,
  payload: s,
});
const reset = (seq: number): LiveServerMessage => ({
  event: LIVE_WS_EVENTS.RESET,
  payload: { roomId: "r1", seq, serverTime: 2000 },
});

function start(): ClientRoomState {
  return applyServerMessage(null, snap(snapshot())).state!;
}

describe("client state reducer — ordering contract", () => {
  it("applies seq = last + 1", () => {
    const r = applyServerMessage(start(), reset(4));
    expect(r).toMatchObject({ applied: true, needsResync: false });
    expect(r.state!.seq).toBe(4);
  });

  it("drops duplicates and replays (seq <= last)", () => {
    const s = start();
    for (const seq of [1, 2, 3]) {
      expect(applyServerMessage(s, reset(seq))).toEqual({
        state: s,
        applied: false,
        needsResync: false,
      });
    }
  });

  it("asks for a resync on a gap and without a snapshot", () => {
    expect(applyServerMessage(start(), reset(6)).needsResync).toBe(true);
    expect(applyServerMessage(null, reset(1)).needsResync).toBe(true);
  });

  it("applies a spin then its result, ending at the same rest angle for everyone", () => {
    const plan = {
      spinId: "sp1",
      configVersion: 1,
      segmentCount: 4,
      winningIndex: 2,
      fromRotation: 10,
      toRotation: 1900,
      startsAt: 3000,
      durationMs: 6000,
      easing: "ease-out-quart" as const,
    };
    let s = applyServerMessage(start(), {
      event: LIVE_WS_EVENTS.SPIN_STARTED,
      payload: { roomId: "r1", seq: 4, serverTime: 2500, plan },
    }).state!;
    expect(s.phase).toBe("SPINNING");
    s = applyServerMessage(s, {
      event: LIVE_WS_EVENTS.SPIN_RESULT,
      payload: {
        roomId: "r1",
        seq: 5,
        serverTime: 9000,
        result: {
          spinId: "sp1",
          winningIndex: 2,
          segment: s.config!.segments[2]!,
          rotation: 100,
          settledAt: 9000,
        },
      },
    }).state!;
    expect(s).toMatchObject({
      phase: "RESULT",
      spin: null,
      rotation: 100,
      spinCount: 1,
    });
  });

  it("keeps the cached config when the snapshot omits it (same version)", () => {
    const s = start();
    const r = applyServerMessage(s, snap(snapshot({ seq: 9, config: null })));
    expect(r.state!.config).toBe(s.config);
    expect(r.needsResync).toBe(false);
    const other = applyServerMessage(
      s,
      snap(snapshot({ seq: 9, config: null, configVersion: 2 })),
    );
    expect(other.needsResync).toBe(true);
  });

  it("ignores an older snapshot", () => {
    const s = applyServerMessage(start(), reset(4)).state!;
    expect(applyServerMessage(s, snap(snapshot({ seq: 3 }))).applied).toBe(
      false,
    );
  });

  it("presence: latest serverTime wins (volatile, unordered)", () => {
    const s = start();
    const p = (serverTime: number, viewers: number): LiveServerMessage => ({
      event: LIVE_WS_EVENTS.PRESENCE,
      payload: {
        roomId: "r1",
        serverTime,
        viewers,
        hostOnline: false,
        joined: [],
        joinedOverflow: 0,
        left: 0,
      },
    });
    const a = applyServerMessage(s, p(5000, 50)).state!;
    expect(a).toMatchObject({ viewers: 50, host: { online: false } });
    expect(applyServerMessage(a, p(4000, 10)).applied).toBe(false);
  });
});

describe("clock sync", () => {
  it("estimates the offset from the lowest-RTT sample", () => {
    const clock = createClockSync();
    // server is 5,000 ms ahead; noisy samples with queueing delay
    clock.addSample({ t0: 0, serverTime: 5_000 + 150, t1: 400 }); // rtt 400, skewed
    clock.addSample({ t0: 1000, serverTime: 6_000 + 10, t1: 1020 }); // rtt 20
    clock.addSample({ t0: 2000, serverTime: 7_000 + 90, t1: 2300 }); // rtt 300
    expect(clock.bestRtt()).toBe(20);
    expect(clock.offset()).toBe(5_000);
    expect(clock.serverNow(10_000)).toBe(15_000);
  });

  it("ignores nonsense samples", () => {
    const clock = createClockSync();
    clock.addSample({ t0: 10, serverTime: 5, t1: 5 });
    clock.addSample({ t0: 0, serverTime: Number.NaN, t1: 5 });
    expect(clock.sampleCount()).toBe(0);
    expect(clock.offset()).toBe(0);
  });
});

describe("reconnect backoff", () => {
  it("grows exponentially, capped, with full jitter", () => {
    expect(reconnectDelay(0, { random: () => 0.999 })).toBeLessThan(500);
    expect(reconnectDelay(3, { random: () => 0.999 })).toBeLessThan(4000);
    expect(reconnectDelay(30, { random: () => 0.999 })).toBeLessThan(15_000);
    expect(reconnectDelay(5, { random: () => 0 })).toBe(0);
  });

  it("honours the server's retryAfterMs as a floor, jittered above it", () => {
    const delays = [0, 0.5, 0.99].map((r) =>
      reconnectDelay(0, { retryAfterMs: 2000, random: () => r }),
    );
    expect(Math.min(...delays)).toBe(2000);
    expect(new Set(delays).size).toBe(3);
  });

  it("spreads a reconnect storm instead of synchronizing it", () => {
    const delays = Array.from({ length: 10_000 }, () => reconnectDelay(4));
    const buckets = new Array(8).fill(0);
    for (const d of delays) buckets[Math.min(7, Math.floor(d / 1000))]++;
    // 8 s window → roughly uniform (each bucket 12.5% ± slack)
    for (const b of buckets) expect(b).toBeGreaterThan(900);
  });
});

describe("rate limiter (token bucket)", () => {
  it("allows the burst, then refills at the sustained rate", () => {
    let t = 0;
    const limiter = createRateLimiter({
      capacity: 3,
      refillPerSecond: 2,
      now: () => t,
    });
    expect([1, 2, 3].map(() => limiter.take("ip").allowed)).toEqual([
      true,
      true,
      true,
    ]);
    const denied = limiter.take("ip");
    expect(denied).toEqual({ allowed: false, retryAfterMs: 500 });
    t += 500;
    expect(limiter.take("ip").allowed).toBe(true);
    expect(limiter.take("other").allowed).toBe(true);
  });

  it("bounds memory by pruning idle (full) buckets", () => {
    let t = 0;
    const limiter = createRateLimiter({
      capacity: 1,
      refillPerSecond: 1,
      now: () => t,
      maxKeys: 100,
    });
    for (let i = 0; i < 100; i++) limiter.take(`ip-${i}`);
    t += 5_000;
    limiter.take("new-ip");
    expect(limiter.size()).toBe(1);
  });
});
