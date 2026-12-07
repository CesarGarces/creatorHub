import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LIVE_LIMITS, type Admission } from "../runtime/live-engine";
import { LIVE_WS_EVENTS, type PresencePayload } from "../shared/protocol";
import { createSeededRandom } from "../shared/random";
import { setupEngine } from "./helpers/fixtures";

const T0 = Date.UTC(2026, 0, 10, 20, 0, 0);
const FLUSH = DEFAULT_LIVE_LIMITS.presenceFlushMs;
const GRACE = DEFAULT_LIVE_LIMITS.reconnectGraceMs;

/** Admission control out of the way: these tests measure the engine itself. */
const UNTHROTTLED = {
  globalJoinRate: { capacity: 1_000_000, refillPerSecond: 1_000_000 },
  joinRatePerIp: { capacity: 1_000_000, refillPerSecond: 1_000_000 },
};

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
});
afterEach(() => {
  vi.useRealTimers();
});

function presenceEvents(recorder: ReturnType<typeof setupEngine>["recorder"]) {
  return recorder.ofEvent(LIVE_WS_EVENTS.PRESENCE).map((b) => ({
    ...(b.message.payload as PresencePayload),
    volatile: b.volatile,
  }));
}

describe("burst of simultaneous entries", () => {
  it("10,000 joins in one burst produce ONE presence broadcast", () => {
    const { engine, recorder, createRoom, joinViewer } = setupEngine({
      limits: UNTHROTTLED,
    });
    const room = createRoom();
    const started = performance.now();
    for (let i = 0; i < 10_000; i++) joinViewer(room.joinToken, `fan ${i}`);
    const elapsed = performance.now() - started;

    vi.advanceTimersByTime(FLUSH);
    const presence = presenceEvents(recorder);
    expect(presence).toHaveLength(1);
    expect(presence[0]).toMatchObject({
      viewers: 10_000,
      joinedOverflow: 10_000 - DEFAULT_LIVE_LIMITS.presenceMaxNames,
      left: 0,
      volatile: true,
    });
    expect(presence[0]!.joined).toHaveLength(
      DEFAULT_LIVE_LIMITS.presenceMaxNames,
    );
    expect(engine.stats()).toMatchObject({
      viewersOnline: 10_000,
      connections: 10_000,
    });
    // Generous bound (CI machines vary): joins are O(1) bookkeeping.
    expect(elapsed).toBeLessThan(5_000);
  });

  it("presence broadcasts are bounded by time, not by traffic", () => {
    const { recorder, createRoom, joinViewer } = setupEngine({
      limits: UNTHROTTLED,
    });
    const room = createRoom();
    // 20,000 joins spread over 10 s (one every 0.5 ms)
    for (let i = 0; i < 20_000; i++) {
      joinViewer(room.joinToken, `fan ${i}`);
      if (i % 2 === 1) vi.advanceTimersByTime(1);
    }
    vi.advanceTimersByTime(FLUSH);
    const count = presenceEvents(recorder).length;
    expect(count).toBeLessThanOrEqual(Math.ceil(10_000 / FLUSH) + 1);
    expect(presenceEvents(recorder).at(-1)!.viewers).toBe(20_000);
  });
});

describe("burst of simultaneous exits", () => {
  it("mass disconnect: the count drops at once, identities are kept for the grace window, then freed", () => {
    const { engine, recorder, createRoom, connectHost, joinViewer } =
      setupEngine({ limits: UNTHROTTLED });
    const room = createRoom();
    const host = connectHost(room.hostToken);
    const viewers = Array.from({ length: 5_000 }, (_, i) =>
      joinViewer(room.joinToken, `fan ${i}`),
    );
    vi.advanceTimersByTime(FLUSH);
    recorder.clear();

    const timersBefore = vi.getTimerCount();
    for (const v of viewers) engine.disconnect(v.id); // e.g. the stream's CDN blips
    // One grace sweep + one presence flush — not one timer per viewer.
    expect(vi.getTimerCount() - timersBefore).toBeLessThanOrEqual(2);
    vi.advanceTimersByTime(FLUSH);
    expect(presenceEvents(recorder)).toEqual([
      expect.objectContaining({ viewers: 0, left: 0, joined: [] }),
    ]);
    const during = engine.handleCommand(host.id, { type: "list_participants" });
    expect((during as { value: { total: number } }).value.total).toBe(5_000);

    vi.advanceTimersByTime(GRACE);
    const after = engine.handleCommand(host.id, { type: "list_participants" });
    expect((after as { value: { total: number } }).value.total).toBe(0);
    expect(presenceEvents(recorder).at(-1)).toMatchObject({
      viewers: 0,
      left: 5_000,
    });
    expect(engine.stats()).toMatchObject({ connections: 1, viewersOnline: 0 });
  });

  it("closing the tab (intentional leave) frees the viewer immediately", () => {
    const { engine, createRoom, connectHost, joinViewer } = setupEngine();
    const room = createRoom();
    const host = connectHost(room.hostToken);
    const v = joinViewer(room.joinToken, "Ana");
    engine.disconnect(v.id, { intentional: true });
    const list = engine.handleCommand(host.id, { type: "list_participants" });
    expect((list as { value: { total: number } }).value.total).toBe(0);
  });

  it("a reconnect storm after a blip restores everyone without join/leave noise", () => {
    const { engine, recorder, createRoom, joinViewer } = setupEngine({
      limits: UNTHROTTLED,
    });
    const room = createRoom();
    const viewers = Array.from({ length: 3_000 }, (_, i) =>
      joinViewer(room.joinToken, `fan ${i}`),
    );
    vi.advanceTimersByTime(FLUSH);
    recorder.clear();

    for (const v of viewers) engine.disconnect(v.id);
    viewers.forEach((v, i) => {
      const admission = engine.admit({
        auth: { viewerToken: v.snapshot.you.viewerToken },
        ip: `10.1.${i >> 8}.${i & 255}`,
      });
      if (!admission.ok) throw new Error(admission.error.code);
      const r = engine.connect(`${v.id}-re`, admission.value);
      if (!r.ok) throw new Error(r.error.code);
    });
    vi.advanceTimersByTime(FLUSH);
    // 3,000 went offline and came back in the same window: net zero, nothing to announce.
    expect(presenceEvents(recorder)).toEqual([]);
    expect(engine.stats().viewersOnline).toBe(3_000);
  });
});

describe("join/leave flapping", () => {
  it("join + leave inside one window is never announced", () => {
    const { engine, recorder, createRoom, joinViewer } = setupEngine();
    const room = createRoom();
    const v = joinViewer(room.joinToken, "Blink");
    engine.disconnect(v.id, { intentional: true });
    vi.advanceTimersByTime(FLUSH);
    expect(presenceEvents(recorder)).toEqual([]);
  });

  it("a viewer bouncing 100 times keeps one identity and one seat", () => {
    const { engine, recorder, createRoom, connectHost, joinViewer } =
      setupEngine({ limits: UNTHROTTLED });
    const room = createRoom();
    const host = connectHost(room.hostToken);
    const first = joinViewer(room.joinToken, "Flappy");
    vi.advanceTimersByTime(FLUSH);
    recorder.clear();
    let current = first.id;
    for (let i = 0; i < 100; i++) {
      engine.disconnect(current);
      const admission = engine.admit({
        auth: { viewerToken: first.snapshot.you.viewerToken },
        ip: "7.7.7.7",
      });
      if (!admission.ok) throw new Error(admission.error.code);
      current = `flap-${i}`;
      engine.connect(current, admission.value);
      vi.advanceTimersByTime(3);
    }
    vi.advanceTimersByTime(FLUSH);
    expect(presenceEvents(recorder)).toEqual([]);
    const list = engine.handleCommand(host.id, { type: "list_participants" });
    expect((list as { value: { total: number } }).value.total).toBe(1);
    expect(engine.stats().viewersOnline).toBe(1);
  });
});

describe("randomized churn — engine matches a reference model", () => {
  it("20,000 random joins / drops / resumes / leaves keep every counter exact", () => {
    const { engine, recorder, createRoom, connectHost, joinViewer } =
      setupEngine({ limits: UNTHROTTLED });
    const room = createRoom();
    const host = connectHost(room.hostToken);
    const rng = createSeededRandom(2026);

    type Model = {
      token: string;
      conn: string | null;
      offlineSince: number | null;
    };
    const model = new Map<string, Model>();
    const online = () => [...model.values()].filter((m) => m.conn !== null);
    let n = 0;
    let elapsed = 0;
    /** Moves the fake clock AND the model's grace expiry together. */
    const advance = (ms: number) => {
      vi.advanceTimersByTime(ms);
      elapsed += ms;
      for (const [id, m] of model) {
        if (
          m.conn === null &&
          m.offlineSince !== null &&
          elapsed - m.offlineSince >= GRACE
        ) {
          model.delete(id);
        }
      }
    };

    for (let step = 0; step < 20_000; step++) {
      const roll = rng.float();
      if (roll < 0.4 || model.size === 0) {
        const v = joinViewer(room.joinToken, `fan ${n++}`);
        model.set(v.snapshot.you.viewerId!, {
          token: v.snapshot.you.viewerToken!,
          conn: v.id,
          offlineSince: null,
        });
      } else {
        const keys = [...model.keys()];
        const id = keys[rng.int(keys.length)]!;
        const m = model.get(id)!;
        if (m.conn && roll < 0.7) {
          engine.disconnect(m.conn); // drop
          m.conn = null;
          m.offlineSince = elapsed;
        } else if (m.conn && roll < 0.8) {
          engine.disconnect(m.conn, { intentional: true }); // leave
          model.delete(id);
        } else if (!m.conn) {
          const a = engine.admit({
            auth: { viewerToken: m.token },
            ip: `10.9.${(step >> 8) & 255}.${step & 255}`,
          });
          if (!a.ok) throw new Error(a.error.code);
          const conn = `resume-${step}`;
          const r = engine.connect(conn, a.value as Admission);
          if (!r.ok) throw new Error(r.error.code);
          m.conn = conn;
          m.offlineSince = null;
        }
      }
      if (step % 50 === 0) advance(100);
      if (step % 1000 === 0) {
        expect(engine.stats().viewersOnline).toBe(online().length);
      }
    }

    advance(FLUSH);
    expect(engine.stats().viewersOnline).toBe(online().length);
    expect(presenceEvents(recorder).at(-1)!.viewers).toBe(online().length);
    const list = engine.handleCommand(host.id, { type: "list_participants" });
    expect((list as { value: { total: number } }).value.total).toBe(model.size);
    expect(presenceEvents(recorder).length).toBeLessThanOrEqual(
      elapsed / FLUSH + 2,
    );
  });
});

describe("admission control", () => {
  it("per-IP: a single client can't hammer the handshake", () => {
    const { engine, createRoom } = setupEngine();
    const room = createRoom();
    const results = Array.from({ length: 100 }, () =>
      engine.admit({
        auth: { token: room.joinToken, name: "Bot" },
        ip: "6.6.6.6",
      }),
    );
    const allowed = results.filter((r) => r.ok).length;
    expect(allowed).toBe(DEFAULT_LIVE_LIMITS.joinRatePerIp.capacity);
    const denied = results.find((r) => !r.ok);
    expect(denied && !denied.ok && denied.error).toMatchObject({
      code: "RATE_LIMITED",
      retryAfterMs: expect.any(Number),
    });
    // other people are unaffected
    expect(
      engine.admit({
        auth: { token: room.joinToken, name: "Ana" },
        ip: "1.2.3.4",
      }).ok,
    ).toBe(true);
  });

  it("invalid tokens spend the same budget (no free brute force)", () => {
    const { engine } = setupEngine();
    const results = Array.from({ length: 50 }, (_, i) =>
      engine.admit({
        auth: { token: `guess-${i}.sig`, name: "Bot" },
        ip: "6.6.6.6",
      }),
    );
    expect(
      results.filter((r) => !r.ok && r.error.code === "RATE_LIMITED").length,
    ).toBe(50 - DEFAULT_LIVE_LIMITS.joinRatePerIp.capacity);
  });

  it("per-process: a thundering herd is told to come back later, then admitted", () => {
    const { engine, createRoom } = setupEngine({
      limits: {
        globalJoinRate: { capacity: 1_000, refillPerSecond: 500 },
        joinRatePerIp: { capacity: 1_000_000, refillPerSecond: 1_000_000 },
      },
    });
    const room = createRoom();
    const results = Array.from({ length: 3_000 }, (_, i) =>
      engine.admit({
        auth: { token: room.joinToken, name: `fan ${i}` },
        ip: `10.${i >> 8}.0.${i & 255}`,
      }),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1_000);
    const overloaded = results.filter((r) => !r.ok);
    expect(
      overloaded.every(
        (r) =>
          !r.ok && r.error.code === "OVERLOADED" && r.error.retryAfterMs! > 0,
      ),
    ).toBe(true);
    vi.advanceTimersByTime(1_000);
    const later = Array.from({ length: 600 }, (_, i) =>
      engine.admit({
        auth: { token: room.joinToken, name: `late ${i}` },
        ip: `11.${i >> 8}.0.${i & 255}`,
      }),
    );
    expect(later.filter((r) => r.ok)).toHaveLength(500);
  });

  it("the host is never throttled out of their own room", () => {
    const { engine, createRoom } = setupEngine();
    const room = createRoom();
    for (let i = 0; i < 100; i++)
      engine.admit({ auth: { token: "x.y", name: "Bot" }, ip: "10.0.0.1" });
    const host = engine.admit({
      auth: { token: room.hostToken },
      ip: "10.0.0.1",
    });
    expect(host.ok && host.value.role).toBe("host");
  });

  it("room capacity: ROOM_FULL for newcomers, known viewers can still come back", () => {
    const { engine, createRoom, joinViewer } = setupEngine({
      limits: { ...UNTHROTTLED, maxViewersPerRoom: 100 },
    });
    const room = createRoom();
    const viewers = Array.from({ length: 100 }, (_, i) =>
      joinViewer(room.joinToken, `fan ${i}`),
    );
    const full = engine.admit({
      auth: { token: room.joinToken, name: "one more" },
      ip: "5.5.5.5",
    });
    expect(full.ok ? "ok" : full.error.code).toBe("ROOM_FULL");

    engine.disconnect(viewers[0]!.id);
    const back = engine.admit({
      auth: { viewerToken: viewers[0]!.snapshot.you.viewerToken },
      ip: "5.5.5.5",
    });
    if (!back.ok) throw new Error(back.error.code);
    expect(engine.connect("back", back.value).ok).toBe(true);
  });
});

describe("broadcast classes under load", () => {
  it("state events are reliable, presence is volatile (droppable under backpressure)", () => {
    const { engine, recorder, createRoom, connectHost, joinViewer } =
      setupEngine({ limits: UNTHROTTLED });
    const room = createRoom();
    const host = connectHost(room.hostToken);
    for (let i = 0; i < 500; i++) joinViewer(room.joinToken, `fan ${i}`);
    engine.handleCommand(host.id, { type: "spin" });
    vi.advanceTimersByTime(10_000);
    for (const b of recorder.broadcasts) {
      expect(b.volatile).toBe(b.message.event === LIVE_WS_EVENTS.PRESENCE);
    }
    expect(recorder.ofEvent(LIVE_WS_EVENTS.SPIN_STARTED)).toHaveLength(1);
    expect(recorder.ofEvent(LIVE_WS_EVENTS.SPIN_RESULT)).toHaveLength(1);
  });

  it("a spin during a join storm is still exactly one plan and one result", () => {
    const { engine, recorder, createRoom, connectHost, joinViewer } =
      setupEngine({ limits: UNTHROTTLED });
    const room = createRoom();
    const host = connectHost(room.hostToken);
    for (let i = 0; i < 2_000; i++) {
      joinViewer(room.joinToken, `fan ${i}`);
      if (i === 1_000) engine.handleCommand(host.id, { type: "spin" });
      if (i % 10 === 0) vi.advanceTimersByTime(5);
    }
    vi.advanceTimersByTime(10_000);
    expect(recorder.ofEvent(LIVE_WS_EVENTS.SPIN_STARTED)).toHaveLength(1);
    expect(recorder.ofEvent(LIVE_WS_EVENTS.SPIN_RESULT)).toHaveLength(1);
  });
});
