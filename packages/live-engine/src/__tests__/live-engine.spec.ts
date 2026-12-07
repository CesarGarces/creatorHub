import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIVE_LIMITS,
  type LiveDomainEvent,
} from "../runtime/live-engine";
import {
  applyServerMessage,
  type ClientRoomState,
} from "../shared/client-state";
import {
  LIVE_WS_EVENTS,
  type LiveServerMessage,
  type RoomSnapshot,
} from "../shared/protocol";
import {
  segmentIndexAtRotation,
  spinEndsAt,
  type SpinPlan,
} from "../shared/spin-math";
import { IBAI, setupEngine, textSlots } from "./helpers/fixtures";

const T0 = Date.UTC(2026, 0, 10, 20, 0, 0);

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
});
afterEach(() => {
  vi.useRealTimers();
});

function expectError(
  result: { ok: boolean; error?: { code: string } },
  code: string,
) {
  expect(result.ok ? "ok" : result.error!.code).toBe(code);
}

function spinAck(value: unknown) {
  return value as { spinId: string; startsAt: number; seq: number };
}

describe("room creation — host flow", () => {
  it("creates a roulette and returns a secure share link + host token", () => {
    const events: LiveDomainEvent[] = [];
    const { createRoom } = setupEngine({
      onDomainEvent: (e) => events.push(e),
    });
    const room = createRoom({
      mode: "text",
      title: "Donations",
      slots: ["donate $1", "donate $2"],
    });

    expect(room.roomId).toMatch(/^[A-Za-z0-9_-]{22}$/); // 128-bit, URL-safe
    expect(room.shareUrl).toBe(
      `https://app.creatorhub.test/live/${room.roomId}#t=${room.joinToken}`,
    );
    // Token in the #fragment: never sent to servers, logs or Referer headers.
    expect(new URL(room.shareUrl).search).toBe("");
    expect(room.hostToken).not.toBe(room.joinToken);
    expect(room.expiresAt).toBe(T0 + DEFAULT_LIVE_LIMITS.roomTtlMs);
    expect(room.config.segments.map((s) => s.label)).toEqual([
      "donate $1",
      "donate $2",
    ]);
    expect(events).toEqual([
      expect.objectContaining({
        type: "live.room.created",
        hostId: IBAI.id,
        mode: "text",
        segmentCount: 2,
      }),
    ]);
  });

  it("room ids are unguessable and unique", () => {
    const { engine } = setupEngine({
      limits: { maxActiveRoomsPerHost: 1_000 },
    });
    const ids = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const r = engine.createRoom({
        host: IBAI,
        config: { mode: "colors", colors: ["#f00", "#000"] },
      });
      if (r.ok) ids.add(r.value.roomId);
    }
    expect(ids.size).toBe(500);
  });

  it("rejects invalid configs with field details", () => {
    const { engine } = setupEngine();
    const r = engine.createRoom({
      host: IBAI,
      config: { mode: "text", slots: ["ok", ""] },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("INVALID_CONFIG");
      expect(r.error.details).toEqual([
        expect.objectContaining({ path: "slots[1]", code: "EMPTY_LABEL" }),
      ]);
    }
  });

  it("validates the host profile (name required, only https avatars)", () => {
    const { engine } = setupEngine();
    const config = { mode: "colors", colors: ["#f00", "#000"] };
    expectError(
      engine.createRoom({ host: { id: "u1", displayName: "  " }, config }),
      "BAD_REQUEST",
    );
    expectError(
      engine.createRoom({ host: { id: "", displayName: "Ibai" }, config }),
      "BAD_REQUEST",
    );
    const { createRoom, connectHost } = setupEngine();
    const room = createRoom(config, {
      id: "u2",
      displayName: "Ibai",
      avatarUrl: "javascript:alert(1)",
    });
    expect(connectHost(room.hostToken).snapshot.host.avatarUrl).toBeNull();
  });

  it("limits concurrent live roulettes per host", () => {
    const { engine } = setupEngine({ limits: { maxActiveRoomsPerHost: 2 } });
    const config = { mode: "colors", colors: ["#f00", "#000"] };
    expect(engine.createRoom({ host: IBAI, config }).ok).toBe(true);
    expect(engine.createRoom({ host: IBAI, config }).ok).toBe(true);
    expectError(engine.createRoom({ host: IBAI, config }), "HOST_ROOM_LIMIT");
    expect(
      engine.createRoom({ host: { id: "other", displayName: "Auron" }, config })
        .ok,
    ).toBe(true);
  });
});

describe("viewer flow — no account, only a name", () => {
  it("joins with the link and a name, and sees who created the roulette", () => {
    const { createRoom, joinViewer } = setupEngine();
    const room = createRoom();
    const { snapshot } = joinViewer(room.joinToken, "Ana");
    expect(snapshot).toMatchObject({
      roomId: room.roomId,
      phase: "IDLE",
      host: { displayName: "Ibai", online: false },
      you: { role: "viewer", name: "Ana" },
    });
    expect(snapshot.you.viewerId).toMatch(/^v_/);
    expect(snapshot.you.viewerToken).toEqual(expect.any(String));
    expect(snapshot.config!.segments).toHaveLength(6);
  });

  it("requires a valid, non-reserved name", () => {
    const { engine, createRoom } = setupEngine();
    const room = createRoom();
    const admit = (name: unknown) =>
      engine.admit({ auth: { token: room.joinToken, name }, ip: "1.1.1.1" });
    expectError(admit(undefined), "INVALID_NAME");
    expectError(admit("   "), "INVALID_NAME");
    expectError(admit("IBAI"), "NAME_RESERVED");
    expect(admit("Ibai's fan").ok).toBe(true);
  });

  it("refuses missing, forged and expired links", () => {
    const { engine, createRoom } = setupEngine();
    const room = createRoom();
    const admit = (auth: unknown) => engine.admit({ auth, ip: "1.1.1.1" });
    expectError(admit(undefined), "BAD_REQUEST");
    expectError(admit({ name: "Ana" }), "INVALID_TOKEN");
    expectError(
      admit({ token: `${room.joinToken}x`, name: "Ana" }),
      "INVALID_TOKEN",
    );
    const otherEngine = setupEngine({
      tokenSecrets: ["a-completely-different-secret-value-123"],
    });
    const foreign = otherEngine.createRoom();
    expectError(
      admit({ token: foreign.joinToken, name: "Ana" }),
      "INVALID_TOKEN",
    );

    vi.setSystemTime(room.expiresAt);
    expectError(admit({ token: room.joinToken, name: "Ana" }), "TOKEN_EXPIRED");
  });

  it("rotating the link revokes the old one, keeps the current audience, and tells only the host", () => {
    const { engine, recorder, createRoom, connectHost, joinViewer } =
      setupEngine();
    const room = createRoom();
    const host = connectHost(room.hostToken);
    const viewer = joinViewer(room.joinToken, "Ana");

    const ack = engine.handleCommand(host.id, { type: "rotate_link" });
    expect(ack.ok).toBe(true);
    const rotated = (
      ack as {
        value: { joinToken: string; shareUrl: string; linkVersion: number };
      }
    ).value;
    expect(rotated.linkVersion).toBe(2);

    expectError(
      engine.admit({
        auth: { token: room.joinToken, name: "Late" },
        ip: "2.2.2.2",
      }),
      "LINK_REVOKED",
    );
    expect(
      engine.admit({
        auth: { token: rotated.joinToken, name: "Late" },
        ip: "2.2.2.2",
      }).ok,
    ).toBe(true);
    // Existing viewer is unaffected.
    expect(engine.handleCommand(viewer.id, { type: "resync" }).ok).toBe(true);
    const linkEvents = recorder.ofEvent(LIVE_WS_EVENTS.LINK_ROTATED);
    expect(linkEvents).toHaveLength(1);
    expect(linkEvents[0]!.audience).toBe("hosts");
  });

  it("reconnects as the same person with the viewer token (no name prompt)", () => {
    const { engine, createRoom, joinViewer } = setupEngine();
    const room = createRoom();
    const first = joinViewer(room.joinToken, "Ana");
    engine.disconnect(first.id); // network drop

    const admission = engine.admit({
      auth: { viewerToken: first.snapshot.you.viewerToken },
      ip: "1.1.1.1",
    });
    if (!admission.ok) throw new Error(admission.error.code);
    const again = engine.connect("conn-again", admission.value);
    expect(again.ok && again.value.snapshot.you).toMatchObject({
      viewerId: first.snapshot.you.viewerId,
      name: "Ana",
    });
  });

  it("a second tab with the same identity replaces the first (no double counting)", () => {
    const { engine, recorder, createRoom, joinViewer } = setupEngine();
    const room = createRoom();
    const first = joinViewer(room.joinToken, "Ana");
    const admission = engine.admit({
      auth: { viewerToken: first.snapshot.you.viewerToken },
      ip: "1.1.1.1",
    });
    if (!admission.ok) throw new Error();
    engine.connect("tab-2", admission.value);
    expect(recorder.kicked).toEqual([
      { connectionId: first.id, reason: "replaced" },
    ]);
    expect(engine.stats().viewersOnline).toBe(1);
    // the replaced socket's late disconnect event changes nothing
    engine.disconnect(first.id);
    expect(engine.stats().viewersOnline).toBe(1);
  });

  it("keeps the identity even after the grace window (signed name in the token)", () => {
    const { engine, createRoom, joinViewer } = setupEngine();
    const room = createRoom();
    const first = joinViewer(room.joinToken, "Ana");
    engine.disconnect(first.id);
    vi.advanceTimersByTime(DEFAULT_LIVE_LIMITS.reconnectGraceMs + 1);
    const admission = engine.admit({
      auth: { viewerToken: first.snapshot.you.viewerToken },
      ip: "1.1.1.1",
    });
    if (!admission.ok) throw new Error(admission.error.code);
    const r = engine.connect("back", admission.value);
    expect(r.ok && r.value.snapshot.you).toMatchObject({
      viewerId: first.snapshot.you.viewerId,
      name: "Ana",
    });
  });

  it("omits the config from the snapshot when the client already has that version", () => {
    const { engine, createRoom } = setupEngine();
    const room = createRoom();
    const admission = engine.admit({
      auth: { token: room.joinToken, name: "Ana", knownConfigVersion: 1 },
      ip: "1.1.1.1",
    });
    if (!admission.ok) throw new Error();
    const r = engine.connect("c1", admission.value);
    expect(r.ok && r.value.snapshot.config).toBeNull();
  });
});

describe("invite preview (peek) — before typing a name", () => {
  it("shows who invited you, only for a valid, current link", () => {
    const { engine, createRoom, connectHost, joinViewer } = setupEngine();
    const room = createRoom({
      mode: "text",
      title: "Donations",
      slots: textSlots(8),
    });
    connectHost(room.hostToken);
    joinViewer(room.joinToken, "Ana");
    const preview = engine.peek(room.joinToken);
    expect(preview).toEqual({
      ok: true,
      value: expect.objectContaining({
        roomId: room.roomId,
        title: "Donations",
        mode: "text",
        segmentCount: 8,
        host: { displayName: "Ibai", avatarUrl: null, online: true },
        phase: "IDLE",
        viewers: 1,
      }),
    });
    // Peeking creates no viewer and spends no join budget.
    expect(engine.stats().viewersOnline).toBe(1);
  });

  it("refuses forged, host, revoked and ended links", () => {
    const { engine, createRoom, connectHost } = setupEngine();
    const room = createRoom();
    const host = connectHost(room.hostToken);
    expectError(engine.peek(`${room.joinToken}x`), "INVALID_TOKEN");
    expectError(engine.peek(room.hostToken), "INVALID_TOKEN");
    expectError(engine.peek(undefined), "INVALID_TOKEN");
    engine.handleCommand(host.id, { type: "rotate_link" });
    expectError(engine.peek(room.joinToken), "LINK_REVOKED");
    engine.closeRoom(room.roomId, IBAI.id);
    const other = engine.issueHostToken(room.roomId, IBAI.id);
    expectError(other, "ROOM_CLOSED");
  });
});

describe("permission boundaries — viewers are strictly read-only", () => {
  const hostOnly = [
    { type: "spin" },
    { type: "reset" },
    { type: "update_config", config: { mode: "text", slots: ["a", "b"] } },
    { type: "close" },
    { type: "rotate_link" },
    { type: "list_participants" },
  ];

  it.each(hostOnly)("viewer cannot $type", (command) => {
    const { engine, recorder, createRoom, joinViewer } = setupEngine();
    const room = createRoom();
    const viewer = joinViewer(room.joinToken, "Ana");
    const before = structuredClone(engine.getRoomState(room.roomId));
    recorder.clear();

    expectError(engine.handleCommand(viewer.id, command), "FORBIDDEN");
    expect(engine.getRoomState(room.roomId)).toEqual(before);
    expect(
      recorder.broadcasts.filter(
        (b) => b.message.event !== LIVE_WS_EVENTS.PRESENCE,
      ),
    ).toEqual([]);
  });

  it("role claims inside a payload are ignored (role comes from the token)", () => {
    const { engine, createRoom, joinViewer } = setupEngine();
    const room = createRoom();
    const viewer = joinViewer(room.joinToken, "Ana");
    expectError(
      engine.handleCommand(viewer.id, {
        type: "spin",
        role: "host",
        actor: "host",
      }),
      "FORBIDDEN",
    );
  });

  it("viewers may only resync", () => {
    const { engine, createRoom, joinViewer } = setupEngine();
    const room = createRoom();
    const viewer = joinViewer(room.joinToken, "Ana");
    const r = engine.handleCommand(viewer.id, { type: "resync" });
    expect(r.ok && (r.value as RoomSnapshot).you.role).toBe("viewer");
  });

  it("drops a connection that keeps trying forbidden commands", () => {
    const { engine, recorder, createRoom, joinViewer } = setupEngine();
    const room = createRoom();
    const viewer = joinViewer(room.joinToken, "Ana");
    for (let i = 0; i < DEFAULT_LIVE_LIMITS.maxViolations; i++) {
      engine.handleCommand(viewer.id, { type: "spin" });
    }
    expect(recorder.kicked).toEqual([
      { connectionId: viewer.id, reason: "policy_violation" },
    ]);
    expectError(
      engine.handleCommand(viewer.id, { type: "resync" }),
      "FORBIDDEN",
    );
  });

  it.each([
    null,
    "spin",
    42,
    [],
    {},
    { type: "SPIN" },
    { type: "__proto__" },
    { type: "toString" },
  ])("rejects malformed command %j", (command) => {
    const { engine, createRoom, connectHost } = setupEngine();
    const host = connectHost(createRoom().hostToken);
    expectError(engine.handleCommand(host.id, command), "BAD_REQUEST");
  });

  it("unknown connections can do nothing", () => {
    const { engine } = setupEngine();
    expectError(engine.handleCommand("ghost", { type: "spin" }), "FORBIDDEN");
  });

  it("host rights are bound to the creator and the room", () => {
    const { engine, createRoom } = setupEngine();
    const a = createRoom();
    const b = createRoom(undefined, { id: "auron", displayName: "Auron" });
    expectError(engine.issueHostToken(b.roomId, IBAI.id), "FORBIDDEN");
    expectError(engine.closeRoom(b.roomId, IBAI.id), "FORBIDDEN");
    expect(engine.issueHostToken(a.roomId, IBAI.id).ok).toBe(true);
  });

  it("re-issued host rights come with the CURRENT share link (after a rotation)", () => {
    const { engine, createRoom, connectHost } = setupEngine();
    const room = createRoom();
    const host = connectHost(room.hostToken);
    const rotated = engine.handleCommand(host.id, { type: "rotate_link" });
    const again = engine.issueHostToken(room.roomId, IBAI.id);
    if (!again.ok || !rotated.ok) throw new Error();
    expect(again.value.shareUrl).toBe(
      (rotated.value as { shareUrl: string }).shareUrl,
    );
    expect(engine.peek(again.value.joinToken).ok).toBe(true);
  });

  it("a join token presented as host credentials only grants viewer access", () => {
    const { engine, createRoom } = setupEngine();
    const room = createRoom();
    const admission = engine.admit({
      auth: { token: room.joinToken, name: "Sneaky" },
      ip: "1.1.1.1",
    });
    expect(admission.ok && admission.value.role).toBe("viewer");
  });
});

describe("spin — deterministic, synchronized result", () => {
  it("broadcasts one plan to everyone, then the result exactly when the wheel stops", () => {
    const events: LiveDomainEvent[] = [];
    const { engine, recorder, createRoom, connectHost, joinViewer } =
      setupEngine({
        onDomainEvent: (e) => events.push(e),
      });
    const room = createRoom();
    const host = connectHost(room.hostToken);
    joinViewer(room.joinToken, "Ana");
    recorder.clear();

    const ack = engine.handleCommand(host.id, { type: "spin" });
    expect(ack.ok).toBe(true);
    const started = recorder.ofEvent(LIVE_WS_EVENTS.SPIN_STARTED);
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({ audience: "all", volatile: false });
    const plan = (started[0]!.message.payload as { plan: SpinPlan }).plan;
    expect(spinAck((ack as { value: unknown }).value).spinId).toBe(plan.spinId);
    expect(plan.startsAt).toBe(T0 + DEFAULT_LIVE_LIMITS.leadInMs);

    vi.advanceTimersByTime(spinEndsAt(plan) - T0 - 1);
    expect(recorder.ofEvent(LIVE_WS_EVENTS.SPIN_RESULT)).toHaveLength(0);
    vi.advanceTimersByTime(1);
    const results = recorder.ofEvent(LIVE_WS_EVENTS.SPIN_RESULT);
    expect(results).toHaveLength(1);
    const result = (
      results[0]!.message.payload as {
        result: { winningIndex: number; rotation: number };
      }
    ).result;
    expect(result.winningIndex).toBe(plan.winningIndex);
    expect(segmentIndexAtRotation(result.rotation, 6)).toBe(plan.winningIndex);
    expect(engine.getRoomState(room.roomId)!.phase).toBe("RESULT");
    expect(events.at(-1)).toMatchObject({
      type: "live.spin.settled",
      winningIndex: plan.winningIndex,
      viewers: 1,
    });
  });

  it("ten simultaneous spin clicks start exactly one spin", () => {
    const { engine, recorder, createRoom, connectHost } = setupEngine();
    const host = connectHost(createRoom().hostToken);
    const acks = Array.from({ length: 10 }, () =>
      engine.handleCommand(host.id, { type: "spin" }),
    );
    expect(acks.filter((a) => a.ok)).toHaveLength(1);
    expect(
      acks
        .filter((a) => !a.ok)
        .every((a) => !a.ok && a.error.code === "INVALID_TRANSITION"),
    ).toBe(true);
    expect(recorder.ofEvent(LIVE_WS_EVENTS.SPIN_STARTED)).toHaveLength(1);
  });

  it("a retried command (same commandId) is applied once and gets the same answer", () => {
    const { engine, recorder, createRoom, connectHost } = setupEngine();
    const room = createRoom();
    const host = connectHost(room.hostToken);
    const first = engine.handleCommand(host.id, {
      type: "spin",
      commandId: "cmd-1",
    });
    vi.advanceTimersByTime(20_000); // spin finished; a NEW spin would be valid now
    const retry = engine.handleCommand(host.id, {
      type: "spin",
      commandId: "cmd-1",
    });
    expect(retry).toEqual(first);
    expect(recorder.ofEvent(LIVE_WS_EVENTS.SPIN_STARTED)).toHaveLength(1);
    expect(engine.getRoomState(room.roomId)!.phase).toBe("RESULT");
  });

  it("a viewer who opens the link mid-spin gets the running plan", () => {
    const { engine, createRoom, connectHost, joinViewer } = setupEngine();
    const room = createRoom();
    const host = connectHost(room.hostToken);
    engine.handleCommand(host.id, { type: "spin" });
    vi.advanceTimersByTime(3_000);
    const late = joinViewer(room.joinToken, "Late");
    expect(late.snapshot.phase).toBe("SPINNING");
    expect(late.snapshot.spin).toEqual(engine.getRoomState(room.roomId)!.spin);
    expect(late.snapshot.serverTime).toBe(T0 + 3_000);
  });

  it("a viewer that followed the live stream ends in the same state as a fresh snapshot", () => {
    const { engine, recorder, createRoom, connectHost, joinViewer } =
      setupEngine();
    const room = createRoom();
    const host = connectHost(room.hostToken);
    const viewer = joinViewer(room.joinToken, "Ana");
    let client: ClientRoomState | null = applyServerMessage(null, {
      event: LIVE_WS_EVENTS.SNAPSHOT,
      payload: viewer.snapshot,
    }).state;
    recorder.clear();

    const script: Array<() => void> = [
      () => engine.handleCommand(host.id, { type: "spin" }),
      () => vi.advanceTimersByTime(7_000),
      () => engine.handleCommand(host.id, { type: "spin" }),
      () => vi.advanceTimersByTime(7_000),
      () =>
        engine.handleCommand(host.id, {
          type: "update_config",
          config: { mode: "text", slots: textSlots(40) },
        }),
      () => engine.handleCommand(host.id, { type: "spin" }),
      () => vi.advanceTimersByTime(7_000),
      () => engine.handleCommand(host.id, { type: "reset" }),
      () => engine.handleCommand(host.id, { type: "spin" }),
      () => vi.advanceTimersByTime(7_000),
    ];
    script.forEach((step) => step());

    const seqs: number[] = [];
    for (const { message } of recorder.broadcasts) {
      if ("seq" in message.payload) seqs.push(message.payload.seq);
      const r = applyServerMessage(client, message as LiveServerMessage);
      expect(r.needsResync).toBe(false);
      client = r.state;
    }
    // seq is gap-free and strictly increasing
    seqs.forEach((s, i) => i > 0 && expect(s).toBe(seqs[i - 1]! + 1));

    const fresh = engine.handleCommand(viewer.id, { type: "resync" });
    const expected = applyServerMessage(null, {
      event: LIVE_WS_EVENTS.SNAPSHOT,
      payload: (fresh as { value: RoomSnapshot }).value,
    }).state!;
    const comparable = (s: ClientRoomState) => ({
      seq: s.seq,
      phase: s.phase,
      configVersion: s.configVersion,
      config: s.config,
      rotation: s.rotation,
      lastResult: s.lastResult,
      spinCount: s.spinCount,
    });
    expect(comparable(client!)).toEqual(comparable(expected));
    expect(client!.spinCount).toBe(4);
  });

  it("config updates are validated and refused mid-spin", () => {
    const { engine, createRoom, connectHost } = setupEngine();
    const host = connectHost(createRoom().hostToken);
    expectError(
      engine.handleCommand(host.id, {
        type: "update_config",
        config: { mode: "text", slots: ["x"] },
      }),
      "INVALID_CONFIG",
    );
    engine.handleCommand(host.id, { type: "spin" });
    expectError(
      engine.handleCommand(host.id, {
        type: "update_config",
        config: { mode: "text", slots: ["a", "b"] },
      }),
      "INVALID_TRANSITION",
    );
  });

  it("rate-limits a host flooding commands", () => {
    const { engine, createRoom, connectHost } = setupEngine();
    const host = connectHost(createRoom().hostToken);
    const acks = Array.from({ length: 100 }, () =>
      engine.handleCommand(host.id, { type: "resync" }),
    );
    const limited = acks.filter(
      (a) => !a.ok && a.error.code === "RATE_LIMITED",
    );
    expect(acks.filter((a) => a.ok)).toHaveLength(
      DEFAULT_LIVE_LIMITS.commandRate.capacity,
    );
    expect(limited).toHaveLength(
      100 - DEFAULT_LIVE_LIMITS.commandRate.capacity,
    );
  });
});

describe("room lifecycle", () => {
  it("host closes: everyone is told, disconnected, and late joiners see it ended", () => {
    const events: LiveDomainEvent[] = [];
    const { engine, recorder, createRoom, connectHost, joinViewer } =
      setupEngine({
        onDomainEvent: (e) => events.push(e),
      });
    const room = createRoom();
    const host = connectHost(room.hostToken);
    const viewers = [
      joinViewer(room.joinToken, "A"),
      joinViewer(room.joinToken, "B"),
    ];

    expect(engine.handleCommand(host.id, { type: "close" }).ok).toBe(true);
    expect(
      recorder.ofEvent(LIVE_WS_EVENTS.CLOSED)[0]!.message.payload,
    ).toMatchObject({ reason: "host_closed" });
    expect(recorder.kicked.map((k) => k.reason)).toEqual([
      "room_closed",
      "room_closed",
      "room_closed",
    ]);
    expect(recorder.kicked.map((k) => k.connectionId).sort()).toEqual(
      [host.id, ...viewers.map((v) => v.id)].sort(),
    );
    expect(events.at(-1)).toMatchObject({
      type: "live.room.closed",
      reason: "host_closed",
      peakViewers: 2,
    });
    expect(engine.stats()).toMatchObject({
      openRooms: 0,
      connections: 0,
      viewersOnline: 0,
    });

    expectError(
      engine.admit({
        auth: { token: room.joinToken, name: "Late" },
        ip: "9.9.9.9",
      }),
      "ROOM_CLOSED",
    );
    vi.advanceTimersByTime(DEFAULT_LIVE_LIMITS.closedRoomRetentionMs);
    expectError(
      engine.admit({
        auth: { token: room.joinToken, name: "Late" },
        ip: "9.9.9.9",
      }),
      "ROOM_NOT_FOUND",
    );
    expect(engine.stats().rooms).toBe(0);
  });

  it("closing mid-spin cancels the pending result", () => {
    const { engine, recorder, createRoom, connectHost } = setupEngine();
    const host = connectHost(createRoom().hostToken);
    engine.handleCommand(host.id, { type: "spin" });
    engine.handleCommand(host.id, { type: "close" });
    vi.advanceTimersByTime(60_000);
    expect(recorder.ofEvent(LIVE_WS_EVENTS.SPIN_RESULT)).toHaveLength(0);
  });

  it("the creator can close from the platform (REST) too", () => {
    const { engine, createRoom } = setupEngine();
    const room = createRoom();
    expect(engine.closeRoom(room.roomId, IBAI.id).ok).toBe(true);
    expect(engine.getRoomState(room.roomId)!.closedReason).toBe("host_closed");
  });

  it("expires after its TTL", () => {
    const { engine, createRoom, connectHost } = setupEngine({
      limits: { roomTtlMs: 60_000, hostAbsenceTimeoutMs: 10 * 60_000 },
    });
    const room = createRoom();
    connectHost(room.hostToken);
    vi.advanceTimersByTime(60_000);
    expect(engine.getRoomState(room.roomId)).toMatchObject({
      phase: "CLOSED",
      closedReason: "expired",
    });
  });

  it("closes when the host is gone too long; a reconnect in time keeps it alive", () => {
    const timeout = DEFAULT_LIVE_LIMITS.hostAbsenceTimeoutMs;
    const { engine, createRoom, connectHost } = setupEngine();
    const room = createRoom();
    const host = connectHost(room.hostToken);
    engine.disconnect(host.id);
    vi.advanceTimersByTime(timeout - 1_000);
    connectHost(room.hostToken);
    vi.advanceTimersByTime(timeout * 2);
    expect(engine.getRoomState(room.roomId)!.phase).toBe("IDLE");

    const lonely = createRoom(undefined, { id: "never", displayName: "Ghost" });
    vi.advanceTimersByTime(timeout);
    expect(engine.getRoomState(lonely.roomId)).toMatchObject({
      phase: "CLOSED",
      closedReason: "host_timeout",
    });
  });

  it("viewers see the host come online and go offline", () => {
    const { engine, recorder, createRoom, connectHost, joinViewer } =
      setupEngine();
    const room = createRoom();
    joinViewer(room.joinToken, "Ana");
    vi.advanceTimersByTime(DEFAULT_LIVE_LIMITS.presenceFlushMs);
    const host = connectHost(room.hostToken);
    vi.advanceTimersByTime(DEFAULT_LIVE_LIMITS.presenceFlushMs);
    engine.disconnect(host.id);
    vi.advanceTimersByTime(DEFAULT_LIVE_LIMITS.presenceFlushMs);
    const online = recorder
      .ofEvent(LIVE_WS_EVENTS.PRESENCE)
      .map((p) => (p.message.payload as { hostOnline: boolean }).hostOnline);
    expect(online).toEqual([false, true, false]);
  });

  it("the host may open several screens (panel, OBS, phone); the oldest is replaced beyond the cap", () => {
    const { recorder, createRoom, connectHost } = setupEngine({
      limits: { maxHostConnections: 2 },
    });
    const room = createRoom();
    const screens = [
      connectHost(room.hostToken),
      connectHost(room.hostToken),
      connectHost(room.hostToken),
    ];
    expect(recorder.kicked).toEqual([
      { connectionId: screens[0]!.id, reason: "replaced" },
    ]);
  });

  it("hosts can page through participants", () => {
    const { engine, createRoom, connectHost, joinViewer } = setupEngine();
    const room = createRoom();
    const host = connectHost(room.hostToken);
    for (let i = 0; i < 120; i++) joinViewer(room.joinToken, `fan ${i}`);
    const page1 = engine.handleCommand(host.id, {
      type: "list_participants",
      limit: 100,
    });
    const v1 = (
      page1 as {
        value: { items: { name: string }[]; total: number; nextCursor: number };
      }
    ).value;
    expect(v1).toMatchObject({ total: 120, nextCursor: 100 });
    expect(v1.items[0]!.name).toBe("fan 0");
    const page2 = engine.handleCommand(host.id, {
      type: "list_participants",
      cursor: 100,
      limit: 100,
    });
    expect(
      (page2 as { value: { items: unknown[]; nextCursor: null } }).value,
    ).toMatchObject({ nextCursor: null });
    expect((page2 as { value: { items: unknown[] } }).value.items).toHaveLength(
      20,
    );
  });

  it("dispose stops every timer", () => {
    const { engine, createRoom, connectHost } = setupEngine();
    const host = connectHost(createRoom().hostToken);
    engine.handleCommand(host.id, { type: "spin" });
    engine.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
