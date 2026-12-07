// Real Socket.IO server + hundreds of real socket.io-client connections.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Server } from "socket.io";
import {
  io as connectClient,
  type Socket as ClientSocket,
} from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import {
  createLiveEngine,
  type LiveEngine,
  type LiveEngineLimits,
} from "../runtime/live-engine";
import {
  attachLiveNamespace,
  LIVE_SOCKET_SERVER_OPTIONS,
  type LiveNamespaceOptions,
} from "../transports/socket-io";
import {
  LIVE_NAMESPACE,
  LIVE_WS_EVENTS,
  type LiveAck,
  type PresencePayload,
  type RoomSnapshot,
  type SpinResultPayload,
  type SpinStartedPayload,
  type TimeSyncAck,
} from "../shared/protocol";
import type { LiveError } from "../shared/errors";
import { BASE_URL, IBAI, SECRET, textSlots } from "./helpers/fixtures";

const VIEWERS = 200;

interface Harness {
  url: string;
  engine: LiveEngine;
  binding: ReturnType<typeof attachLiveNamespace>;
  close(): Promise<void>;
}

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function startServer(
  limits: Partial<LiveEngineLimits> = {},
  bindingOptions: LiveNamespaceOptions = {},
): Promise<Harness> {
  const http = createServer();
  const io = new Server(http, LIVE_SOCKET_SERVER_OPTIONS);
  const engine = createLiveEngine({
    tokenSecrets: [SECRET],
    publicBaseUrl: BASE_URL,
    limits: {
      presenceFlushMs: 50,
      leadInMs: 100,
      globalJoinRate: { capacity: 100_000, refillPerSecond: 100_000 },
      joinRatePerIp: { capacity: 100_000, refillPerSecond: 100_000 },
      ...limits,
    },
  });
  const binding = attachLiveNamespace(
    io.of(LIVE_NAMESPACE),
    engine,
    bindingOptions,
  );
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const { port } = http.address() as AddressInfo;
  const harness: Harness = {
    url: `http://127.0.0.1:${port}${LIVE_NAMESPACE}`,
    engine,
    binding,
    async close() {
      binding.detach();
      engine.dispose();
      await new Promise<void>((resolve) => io.close(() => resolve()));
    },
  };
  cleanups.push(() => harness.close());
  return harness;
}

interface Client {
  socket: ClientSocket;
  snapshot: RoomSnapshot;
  /** Every server event received, in order. */
  events: Array<{ event: string; payload: unknown }>;
}

function openSocket(url: string, auth: Record<string, unknown>): ClientSocket {
  const socket = connectClient(url, {
    auth,
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
    autoConnect: false,
  });
  cleanups.push(() => {
    socket.disconnect();
  });
  return socket;
}

function join(url: string, auth: Record<string, unknown>): Promise<Client> {
  const socket = openSocket(url, auth);
  const events: Client["events"] = [];
  socket.onAny((event, payload) => events.push({ event, payload }));
  return new Promise((resolve, reject) => {
    socket.once(LIVE_WS_EVENTS.SNAPSHOT, (snapshot: RoomSnapshot) =>
      resolve({ socket, snapshot, events }),
    );
    socket.once("connect_error", (err: Error & { data?: LiveError }) =>
      reject(err),
    );
    socket.connect();
  });
}

function connectError(
  url: string,
  auth: Record<string, unknown>,
): Promise<LiveError> {
  const socket = openSocket(url, auth);
  return new Promise((resolve, reject) => {
    socket.once("connect_error", (err: Error & { data?: LiveError }) =>
      resolve(err.data!),
    );
    socket.once(LIVE_WS_EVENTS.SNAPSHOT, () =>
      reject(new Error("should not connect")),
    );
    socket.connect();
  });
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 8_000,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("waitFor: timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
}

const command = (client: Client, payload: unknown) =>
  client.socket
    .timeout(5_000)
    .emitWithAck(LIVE_WS_EVENTS.COMMAND, payload) as Promise<LiveAck>;

const payloadsOf = <T>(client: Client, event: string) =>
  client.events.filter((e) => e.event === event).map((e) => e.payload as T);

function createRoom(h: Harness, slots = textSlots(12)) {
  const r = h.engine.createRoom({
    host: IBAI,
    config: { mode: "text", slots, spinDurationMs: 2_000 },
  });
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

describe("Socket.IO /live — handshake and link security", () => {
  it("refuses bad links at the handshake with a machine-readable code", async () => {
    const h = await startServer();
    const room = createRoom(h);
    expect(await connectError(h.url, {})).toMatchObject({
      code: "INVALID_TOKEN",
    });
    expect(
      await connectError(h.url, { token: "forged.token", name: "Ana" }),
    ).toMatchObject({
      code: "INVALID_TOKEN",
    });
    expect(await connectError(h.url, { token: room.joinToken })).toMatchObject({
      code: "INVALID_NAME",
    });
    expect(
      await connectError(h.url, { token: room.joinToken, name: "Ibai" }),
    ).toMatchObject({
      code: "NAME_RESERVED",
    });
    expect(h.engine.stats().connections).toBe(0);
  });

  it("returns retryAfterMs when a client is rate limited", async () => {
    const h = await startServer({
      joinRatePerIp: { capacity: 2, refillPerSecond: 1 },
    });
    const room = createRoom(h);
    await join(h.url, { token: room.joinToken, name: "A" });
    await join(h.url, { token: room.joinToken, name: "B" });
    const err = await connectError(h.url, { token: room.joinToken, name: "C" });
    expect(err).toMatchObject({
      code: "RATE_LIMITED",
      retryAfterMs: expect.any(Number),
    });
  });

  it("answers time sync for clock-offset estimation", async () => {
    const h = await startServer();
    const room = createRoom(h);
    const viewer = await join(h.url, { token: room.joinToken, name: "Ana" });
    const t0 = Date.now();
    const ack = (await viewer.socket
      .timeout(2_000)
      .emitWithAck(LIVE_WS_EVENTS.TIME_SYNC, t0)) as TimeSyncAck;
    expect(ack.t0).toBe(t0);
    expect(Math.abs(ack.serverTime - Date.now())).toBeLessThan(1_000);
  });
});

describe(`Socket.IO /live — ${VIEWERS} concurrent viewers`, () => {
  it("everyone joins at once, sees the attribution, and the host sees the count", async () => {
    const h = await startServer();
    const room = createRoom(h);
    const host = await join(h.url, { token: room.hostToken });
    expect(host.snapshot.you.role).toBe("host");

    const started = Date.now();
    const viewers = await Promise.all(
      Array.from({ length: VIEWERS }, (_, i) =>
        join(h.url, { token: room.joinToken, name: `fan ${i}` }),
      ),
    );
    for (const v of viewers) {
      expect(v.snapshot.host.displayName).toBe("Ibai");
      expect(v.snapshot.you.role).toBe("viewer");
    }
    await waitFor(() =>
      payloadsOf<PresencePayload>(host, LIVE_WS_EVENTS.PRESENCE).some(
        (p) => p.viewers === VIEWERS,
      ),
    );
    // Coalesced: at most one presence message per flush window (50 ms
    // here), however many joins — holds on a fast laptop or a loaded CI.
    const windows = Math.ceil((Date.now() - started) / 50) + 1;
    const presence = payloadsOf(host, LIVE_WS_EVENTS.PRESENCE).length;
    expect(presence).toBeLessThanOrEqual(Math.min(windows, VIEWERS));
    expect(h.engine.stats()).toMatchObject({
      viewersOnline: VIEWERS,
      connections: VIEWERS + 1,
    });
  });

  it("a viewer socket cannot control the wheel, and is dropped if it keeps trying", async () => {
    const h = await startServer();
    const room = createRoom(h);
    const viewer = await join(h.url, { token: room.joinToken, name: "Ana" });
    const kicked = new Promise((resolve) =>
      viewer.socket.once(LIVE_WS_EVENTS.KICKED, resolve),
    );
    // 5 = DEFAULT_LIVE_LIMITS.maxViolations: the 5th is acked AND kicks.
    for (const type of [
      "spin",
      "reset",
      "close",
      "rotate_link",
      "update_config",
    ]) {
      const ack = await command(viewer, {
        type,
        config: { mode: "text", slots: ["a", "b"] },
      });
      expect(ack.ok ? "ok" : ack.error.code).toBe("FORBIDDEN");
    }
    expect(await kicked).toEqual({ reason: "policy_violation" });
    expect(h.engine.getRoomState(room.roomId)!.phase).toBe("IDLE");
  });

  it("every screen receives the same plan and the same result (no drift)", async () => {
    const h = await startServer();
    const room = createRoom(h);
    const host = await join(h.url, { token: room.hostToken });
    const viewers = await Promise.all(
      Array.from({ length: VIEWERS }, (_, i) =>
        join(h.url, { token: room.joinToken, name: `fan ${i}` }),
      ),
    );

    const ack = await command(host, { type: "spin", commandId: "spin-1" });
    expect(ack.ok).toBe(true);
    const everyone = [host, ...viewers];
    await waitFor(() =>
      everyone.every(
        (c) => payloadsOf(c, LIVE_WS_EVENTS.SPIN_RESULT).length === 1,
      ),
    );

    const plans = everyone.map((c) =>
      payloadsOf<SpinStartedPayload>(c, LIVE_WS_EVENTS.SPIN_STARTED),
    );
    const results = everyone.map((c) =>
      payloadsOf<SpinResultPayload>(c, LIVE_WS_EVENTS.SPIN_RESULT),
    );
    for (let i = 0; i < everyone.length; i++) {
      expect(plans[i]).toHaveLength(1);
      expect(plans[i]![0]!.plan).toEqual(plans[0]![0]!.plan);
      expect(plans[i]![0]!.seq).toBe(plans[0]![0]!.seq);
      expect(results[i]![0]!.result).toEqual(results[0]![0]!.result);
    }
    const plan = plans[0]![0]!.plan;
    expect(results[0]![0]!.result.winningIndex).toBe(plan.winningIndex);
    // The result is never announced before the wheel stops.
    expect(results[0]![0]!.serverTime).toBeGreaterThanOrEqual(
      plan.startsAt + plan.durationMs,
    );
  });

  it("double-clicked spins over the wire start exactly one spin", async () => {
    const h = await startServer();
    const room = createRoom(h);
    const host = await join(h.url, { token: room.hostToken });
    const viewer = await join(h.url, { token: room.joinToken, name: "Ana" });
    const acks = await Promise.all(
      Array.from({ length: 8 }, () => command(host, { type: "spin" })),
    );
    expect(acks.filter((a) => a.ok)).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 200));
    expect(payloadsOf(viewer, LIVE_WS_EVENTS.SPIN_STARTED)).toHaveLength(1);
  });

  it("mass exit: all viewers leave at once, the count returns to zero and memory is freed", async () => {
    const h = await startServer({ reconnectGraceMs: 200 });
    const room = createRoom(h);
    const host = await join(h.url, { token: room.hostToken });
    const viewers = await Promise.all(
      Array.from({ length: VIEWERS }, (_, i) =>
        join(h.url, { token: room.joinToken, name: `fan ${i}` }),
      ),
    );
    await waitFor(() => h.engine.stats().viewersOnline === VIEWERS);

    // Half close the tab (intentional), half lose the network (server-side drop).
    viewers.forEach((v, i) => {
      if (i % 2 === 0) v.socket.disconnect();
      else v.socket.io.engine.close();
    });
    await waitFor(() => h.engine.stats().viewersOnline === 0);
    await waitFor(() =>
      payloadsOf<PresencePayload>(host, LIVE_WS_EVENTS.PRESENCE).some(
        (p) => p.viewers === 0,
      ),
    );
    const total = async () =>
      (
        (await command(host, { type: "list_participants" })) as {
          value: { total: number };
        }
      ).value.total;
    await waitFor(() => h.engine.stats().connections === 1);
    // grace window passes → identities released too
    await new Promise((r) => setTimeout(r, 400));
    expect(await total()).toBe(0);
  });

  it("a viewer opening the link mid-spin lands in the running animation", async () => {
    const h = await startServer();
    const room = createRoom(h);
    const host = await join(h.url, { token: room.hostToken });
    await command(host, { type: "spin" });
    await new Promise((r) => setTimeout(r, 300));
    const late = await join(h.url, { token: room.joinToken, name: "Late" });
    expect(late.snapshot.phase).toBe("SPINNING");
    expect(late.snapshot.spin).toEqual(
      h.engine.getRoomState(room.roomId)!.spin,
    );
  });
});

describe("Socket.IO /live — session rules", () => {
  it("the host ending the roulette closes every viewer screen with a reason", async () => {
    const h = await startServer();
    const room = createRoom(h);
    const host = await join(h.url, { token: room.hostToken });
    const viewers = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        join(h.url, { token: room.joinToken, name: `fan ${i}` }),
      ),
    );
    const disconnected = viewers.map(
      (v) =>
        new Promise<void>((resolve) =>
          v.socket.once("disconnect", () => resolve()),
        ),
    );
    // The host's own socket is closed too — but only after its ack.
    expect(await command(host, { type: "close" })).toEqual({
      ok: true,
      value: { closed: true },
    });
    await Promise.all(disconnected);
    for (const v of viewers) {
      const names = v.events.map((e) => e.event);
      expect(names).toContain(LIVE_WS_EVENTS.CLOSED);
      expect(
        v.events.find((e) => e.event === LIVE_WS_EVENTS.KICKED)?.payload,
      ).toEqual({ reason: "room_closed" });
      // closed arrives before the kick
      expect(names.indexOf(LIVE_WS_EVENTS.CLOSED)).toBeLessThan(
        names.indexOf(LIVE_WS_EVENTS.KICKED),
      );
    }
    expect(
      await connectError(h.url, { token: room.joinToken, name: "Late" }),
    ).toMatchObject({ code: "ROOM_CLOSED" });
  });

  it("the same viewer in a second tab takes over; the first tab is told why", async () => {
    const h = await startServer();
    const room = createRoom(h);
    const first = await join(h.url, { token: room.joinToken, name: "Ana" });
    const kicked = new Promise((resolve) =>
      first.socket.once(LIVE_WS_EVENTS.KICKED, resolve),
    );
    const second = await join(h.url, {
      viewerToken: first.snapshot.you.viewerToken,
    });
    expect(await kicked).toEqual({ reason: "replaced" });
    expect(second.snapshot.you).toMatchObject({
      viewerId: first.snapshot.you.viewerId,
      name: "Ana",
    });
    await waitFor(() => h.engine.stats().viewersOnline === 1);
  });

  it("slow consumers are kicked (and may reconnect) instead of buffering forever", async () => {
    const h = await startServer(
      {},
      { maxBufferedPackets: -1, slowConsumerCheckMs: 60_000 },
    );
    const room = createRoom(h);
    const viewer = await join(h.url, { token: room.joinToken, name: "Ana" });
    const kicked = new Promise((resolve) =>
      viewer.socket.once(LIVE_WS_EVENTS.KICKED, resolve),
    );
    expect(h.binding.sweepSlowConsumers()).toBe(1);
    expect(await kicked).toEqual({ reason: "slow_consumer" });
    // Not an intentional leave: the seat is kept for the grace window.
    await waitFor(() => h.engine.stats().viewersOnline === 0);
    const back = await join(h.url, {
      viewerToken: viewer.snapshot.you.viewerToken,
    });
    expect(back.snapshot.you.viewerId).toBe(viewer.snapshot.you.viewerId);
  });
});
