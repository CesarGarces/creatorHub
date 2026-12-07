// ============================================================
// Live engine — rooms, connections, permissions and broadcasts
// around the pure roulette machine.
//
// Concurrency model (one Node process = one owner of its rooms):
//   Every mutation (admit → connect, command, timer, disconnect) runs
//   synchronously to completion inside one event-loop turn. There is
//   no `await` between reading a room and writing it, so two commands
//   can never interleave: each room is single-writer by construction,
//   without locks. Ten "spin" clicks arriving together are ten
//   sequential transitions — the first one wins, the others get
//   INVALID_TRANSITION. Side effects that may be slow (domain events,
//   persistence) run after the commit and never hold the room.
//
// High churn (joins/leaves):
//   - admission control: per-IP and per-process token buckets;
//   - O(1) join/leave bookkeeping (Maps, counters);
//   - presence is COALESCED: one volatile broadcast per room per
//     `presenceFlushMs`, whatever the number of joins/leaves in it.
//     10,000 joins in a burst = 1 message per viewer, not 10,000;
//   - reconnect grace: a dropped viewer keeps their identity for
//     `reconnectGraceMs`; a blip never shows as leave + join. Grace
//     deadlines live in ONE insertion-ordered Map per room (a FIFO:
//     same grace for everyone ⇒ drop order = expiry order) swept by
//     ONE timer — 25,000 viewers dropping at once cost one timer,
//     not 25,000.
// ============================================================

import { fail, ok, type LiveError, type Result } from "../shared/errors";
import { SPIN_TIMING } from "../shared/constants";
import {
  canRunCommand,
  isLiveCommandType,
  LIVE_WS_EVENTS,
  type CloseReason,
  type KickReason,
  type LiveAck,
  type LiveRole,
  type LiveServerMessage,
  type ParticipantPage,
  type RoomSnapshot,
  type TimeSyncAck,
} from "../shared/protocol";
import type { RandomSource } from "../shared/random";
import {
  validateRouletteConfig,
  type ConfigWarning,
  type RouletteConfig,
} from "../shared/roulette-config";
import { validateParticipantName } from "../shared/participant-name";
import { codePointLength, sanitizeText } from "../shared/text";
import {
  createInitialGameState,
  transition,
  type MachineEffect,
  type MachineEvent,
  type RouletteGameState,
} from "../machine/roulette-machine";
import { cryptoRandom, prefixedId, randomId } from "../security/ids";
import { createTokenService, type TokenService } from "../security/tokens";
import { createRateLimiter, type TokenBucketConfig } from "./rate-limiter";
import { NOOP_TRANSPORT, type LiveTransport } from "./transport";

// ─── Public types ─────────────────────────────────────────────

/** The creator (platform user) who owns a room. */
export interface LiveHost {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
}

export interface LiveEngineLimits {
  maxViewersPerRoom: number;
  maxActiveRoomsPerHost: number;
  /** Control panel + OBS overlay + phone… The oldest is replaced beyond it. */
  maxHostConnections: number;
  roomTtlMs: number;
  reconnectGraceMs: number;
  /** Room closes if no host connection for this long. */
  hostAbsenceTimeoutMs: number;
  presenceFlushMs: number;
  presenceMaxNames: number;
  /** Join / reconnect attempts per IP. */
  joinRatePerIp: TokenBucketConfig;
  /** Join / reconnect attempts per process (thundering-herd guard). */
  globalJoinRate: TokenBucketConfig;
  /** Commands per connection. */
  commandRate: TokenBucketConfig;
  /** Forbidden commands tolerated before a connection is dropped. */
  maxViolations: number;
  /** Closed rooms answer ROOM_CLOSED (not NOT_FOUND) for this long. */
  closedRoomRetentionMs: number;
  leadInMs: number;
  /** Remembered command ids per room (idempotent retries). */
  commandDedupeSize: number;
  maxParticipantsPage: number;
}

export const DEFAULT_LIVE_LIMITS: LiveEngineLimits = {
  maxViewersPerRoom: 25_000,
  maxActiveRoomsPerHost: 3,
  maxHostConnections: 5,
  roomTtlMs: 12 * 60 * 60_000,
  reconnectGraceMs: 20_000,
  hostAbsenceTimeoutMs: 30 * 60_000,
  presenceFlushMs: 500,
  presenceMaxNames: 20,
  joinRatePerIp: { capacity: 20, refillPerSecond: 2 },
  globalJoinRate: { capacity: 2_000, refillPerSecond: 1_000 },
  commandRate: { capacity: 20, refillPerSecond: 10 },
  maxViolations: 5,
  closedRoomRetentionMs: 10 * 60_000,
  leadInMs: SPIN_TIMING.LEAD_IN_MS,
  commandDedupeSize: 64,
  maxParticipantsPage: 200,
};

/** Published for analytics / persistence (→ Redis domain events in the API). */
export type LiveDomainEvent =
  | {
      type: "live.room.created";
      roomId: string;
      hostId: string;
      mode: RouletteConfig["mode"];
      segmentCount: number;
      at: number;
    }
  | {
      type: "live.spin.settled";
      roomId: string;
      hostId: string;
      spinId: string;
      winningIndex: number;
      label: string;
      viewers: number;
      at: number;
    }
  | {
      type: "live.room.closed";
      roomId: string;
      hostId: string;
      reason: CloseReason;
      spinCount: number;
      peakViewers: number;
      at: number;
    };

export interface LiveLogger {
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface LiveEngineOptions {
  /** HMAC secrets (32+ chars). First signs; all verify (rotation). */
  tokenSecrets: readonly string[];
  /** Public web origin, e.g. "https://app.creatorhub.io". */
  publicBaseUrl: string;
  limits?: Partial<LiveEngineLimits>;
  /** Must be the clock timers run on (tests: vi.useFakeTimers()). */
  now?: () => number;
  random?: RandomSource;
  newId?: (prefix: string) => string;
  newRoomId?: () => string;
  onDomainEvent?: (event: LiveDomainEvent) => void;
  logger?: LiveLogger;
}

export interface CreatedRoom {
  roomId: string;
  /** Share with the audience. The token sits in the #fragment. */
  shareUrl: string;
  joinToken: string;
  /** Host control token — only for the creator's own screens. */
  hostToken: string;
  expiresAt: number;
  config: RouletteConfig;
  warnings: ConfigWarning[];
}

export type Admission =
  | {
      role: "host";
      roomId: string;
      hostId: string;
      knownConfigVersion?: number;
    }
  | {
      role: "viewer";
      roomId: string;
      /** Set when resuming with a viewer token. */
      viewerId: string | null;
      name: string;
      knownConfigVersion?: number;
    };

/**
 * What the invite screen shows BEFORE joining ("Ibai invited you…").
 * Only for a valid, current join link — a forged link shows nothing.
 */
export interface RoomPreview {
  roomId: string;
  title: string;
  mode: RouletteConfig["mode"];
  segmentCount: number;
  host: { displayName: string; avatarUrl: string | null; online: boolean };
  phase: RouletteGameState["phase"];
  viewers: number;
  expiresAt: number;
}

export interface ConnectResult {
  roomId: string;
  role: LiveRole;
  snapshot: RoomSnapshot;
}

export interface LiveEngineStats {
  rooms: number;
  openRooms: number;
  connections: number;
  viewersOnline: number;
}

export interface LiveEngine {
  readonly limits: Readonly<LiveEngineLimits>;
  createRoom(input: { host: LiveHost; config: unknown }): Result<CreatedRoom>;
  /** Re-mint control rights (API: after checking the creator's JWT). */
  issueHostToken(
    roomId: string,
    hostId: string,
  ): Result<{
    hostToken: string;
    expiresAt: number;
    /** The current share link (the creator's panel shows it). */
    shareUrl: string;
    joinToken: string;
  }>;
  /** Host closes a room from the platform (REST), not from a socket. */
  closeRoom(roomId: string, hostId: string): Result<{ closed: true }>;
  /** Public info of a room for a valid join link (no state is created). */
  peek(joinToken: unknown): Result<RoomPreview>;
  /** Handshake gate: tokens, rate limits, name. No state is created. */
  admit(handshake: { auth: unknown; ip: string }): Result<Admission>;
  /** Registers an admitted connection and returns its first snapshot. */
  connect(connectionId: string, admission: Admission): Result<ConnectResult>;
  /** `intentional`: the client left (tab closed) — no reconnect grace. */
  disconnect(connectionId: string, options?: { intentional?: boolean }): void;
  handleCommand(connectionId: string, command: unknown): LiveAck;
  timeSync(t0: unknown): TimeSyncAck;
  bindTransport(transport: LiveTransport): void;
  stats(): LiveEngineStats;
  /** Inspection for tests / admin tooling. */
  getRoomState(roomId: string): Readonly<RouletteGameState> | null;
  /** Stops every timer. Rooms are dropped (no broadcast). */
  dispose(): void;
}

// ─── Internal state ───────────────────────────────────────────

type Timer = ReturnType<typeof setTimeout>;

interface ViewerRecord {
  viewerId: string;
  name: string;
  joinedAt: number;
  connectionId: string | null;
}

interface ConnectionRecord {
  id: string;
  roomId: string;
  role: LiveRole;
  viewerId: string | null;
  violations: number;
}

interface Room {
  id: string;
  host: { id: string; displayName: string; avatarUrl: string | null };
  createdAt: number;
  expiresAt: number;
  linkVersion: number;
  game: RouletteGameState;
  viewers: Map<string, ViewerRecord>;
  connections: Set<string>;
  hostConnections: string[];
  onlineViewers: number;
  peakViewers: number;
  /** Offline viewers → disconnect time, oldest first (grace FIFO). */
  offline: Map<string, number>;
  timers: {
    settle: Timer | null;
    hostAbsence: Timer | null;
    expiry: Timer | null;
    presence: Timer | null;
    grace: Timer | null;
  };
  presence: {
    joined: Map<string, string>;
    left: number;
    lastViewers: number;
    lastHostOnline: boolean;
  };
  recentCommands: Map<string, LiveAck>;
}

const MAX_COMMAND_ID_LENGTH = 64;
const MAX_HOST_NAME_LENGTH = 64;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unref(timer: Timer): Timer {
  (timer as { unref?: () => void }).unref?.();
  return timer;
}

function validateHost(
  host: unknown,
): Result<{ id: string; displayName: string; avatarUrl: string | null }> {
  if (!isRecord(host) || typeof host.id !== "string" || !host.id.trim()) {
    return fail("BAD_REQUEST", "A host id is required");
  }
  if (host.id.length > 128) return fail("BAD_REQUEST", "Invalid host id");
  const raw = typeof host.displayName === "string" ? host.displayName : "";
  const displayName = sanitizeText(raw.slice(0, 512), "NFKC");
  if (!displayName || codePointLength(displayName) > MAX_HOST_NAME_LENGTH) {
    return fail("BAD_REQUEST", "A host display name (1-64 chars) is required");
  }
  let avatarUrl: string | null = null;
  if (typeof host.avatarUrl === "string" && host.avatarUrl) {
    try {
      const url = new URL(host.avatarUrl);
      if (url.protocol === "https:") avatarUrl = url.toString();
    } catch {
      // Ignored: an unusable avatar is simply not shown.
    }
  }
  return ok({ id: host.id, displayName, avatarUrl });
}

// ─── Engine ───────────────────────────────────────────────────

export function createLiveEngine(options: LiveEngineOptions): LiveEngine {
  const limits: LiveEngineLimits = {
    ...DEFAULT_LIVE_LIMITS,
    ...options.limits,
  };
  const now = options.now ?? (() => Date.now());
  const random = options.random ?? cryptoRandom;
  const newId = options.newId ?? ((prefix: string) => prefixedId(prefix));
  const newRoomId = options.newRoomId ?? (() => randomId(16));
  const logger: LiveLogger = options.logger ?? { warn() {}, error() {} };
  const baseUrl = options.publicBaseUrl.replace(/\/+$/, "");
  const tokens: TokenService = createTokenService({
    secrets: options.tokenSecrets,
    now,
  });

  const ipLimiter = createRateLimiter({ ...limits.joinRatePerIp, now });
  const globalLimiter = createRateLimiter({ ...limits.globalJoinRate, now });
  const commandLimiter = createRateLimiter({ ...limits.commandRate, now });

  const rooms = new Map<string, Room>();
  const connections = new Map<string, ConnectionRecord>();
  const roomsByHost = new Map<string, Set<string>>();
  let transport: LiveTransport = NOOP_TRANSPORT;

  // ── helpers ──

  const publish = (event: LiveDomainEvent) => {
    try {
      options.onDomainEvent?.(event);
    } catch (err) {
      logger.error("live-engine: domain event handler failed", {
        type: event.type,
        error: (err as Error)?.message,
      });
    }
  };

  const shareUrlFor = (roomId: string, joinToken: string) =>
    `${baseUrl}/live/${encodeURIComponent(roomId)}#t=${joinToken}`;

  const joinTokenFor = (room: Room) =>
    tokens.sign({
      typ: "join",
      rid: room.id,
      lv: room.linkVersion,
      exp: room.expiresAt,
    });

  const isOpen = (room: Room) => room.game.phase !== "CLOSED";

  const broadcast = (
    room: Room,
    message: LiveServerMessage,
    volatile = false,
  ) => transport.broadcast(room.id, "all", message, { volatile });

  const sequenced = (room: Room) => ({
    roomId: room.id,
    seq: room.game.version,
    serverTime: now(),
  });

  const buildSnapshot = (
    room: Room,
    conn: ConnectionRecord,
    knownConfigVersion?: number,
  ): RoomSnapshot => {
    const game = room.game;
    const viewer = conn.viewerId ? room.viewers.get(conn.viewerId) : undefined;
    return {
      ...sequenced(room),
      phase: game.phase,
      host: {
        displayName: room.host.displayName,
        avatarUrl: room.host.avatarUrl,
        online: room.hostConnections.length > 0,
      },
      configVersion: game.configVersion,
      config: knownConfigVersion === game.configVersion ? null : game.config,
      rotation: game.rotation,
      spin: game.phase === "SPINNING" ? game.spin : null,
      lastResult: game.lastResult,
      spinCount: game.spinCount,
      viewers: room.onlineViewers,
      closedReason: game.closedReason,
      expiresAt: room.expiresAt,
      you: {
        role: conn.role,
        viewerId: viewer?.viewerId ?? null,
        name: viewer?.name ?? null,
        viewerToken: viewer
          ? tokens.sign({
              typ: "viewer",
              rid: room.id,
              vid: viewer.viewerId,
              nm: viewer.name,
              exp: room.expiresAt,
            })
          : null,
      },
    };
  };

  // ── presence (coalesced) ──

  const flushPresence = (room: Room) => {
    room.timers.presence = null;
    if (!isOpen(room)) return;
    const p = room.presence;
    const hostOnline = room.hostConnections.length > 0;
    if (
      p.joined.size === 0 &&
      p.left === 0 &&
      p.lastViewers === room.onlineViewers &&
      p.lastHostOnline === hostOnline
    ) {
      return; // e.g. a blip: offline + back online inside one window
    }
    const names: string[] = [];
    for (const name of p.joined.values()) {
      if (names.length >= limits.presenceMaxNames) break;
      names.push(name);
    }
    broadcast(
      room,
      {
        event: LIVE_WS_EVENTS.PRESENCE,
        payload: {
          roomId: room.id,
          serverTime: now(),
          viewers: room.onlineViewers,
          hostOnline,
          joined: names,
          joinedOverflow: p.joined.size - names.length,
          left: p.left,
        },
      },
      true,
    );
    p.joined.clear();
    p.left = 0;
    p.lastViewers = room.onlineViewers;
    p.lastHostOnline = hostOnline;
  };

  const markPresence = (room: Room) => {
    if (room.timers.presence || !isOpen(room)) return;
    room.timers.presence = setTimeout(
      () => flushPresence(room),
      limits.presenceFlushMs,
    );
  };

  // ── timers ──

  const clearTimer = (timer: Timer | null) => {
    if (timer) clearTimeout(timer);
  };

  const scheduleHostAbsence = (room: Room) => {
    clearTimer(room.timers.hostAbsence);
    room.timers.hostAbsence = unref(
      setTimeout(() => {
        room.timers.hostAbsence = null;
        if (isOpen(room) && room.hostConnections.length === 0) {
          applyEvent(room, {
            type: "CLOSE",
            actor: "system",
            reason: "host_timeout",
          });
        }
      }, limits.hostAbsenceTimeoutMs),
    );
  };

  const scheduleSettle = (room: Room, spinId: string, at: number) => {
    clearTimer(room.timers.settle);
    room.timers.settle = setTimeout(
      () => {
        room.timers.settle = null;
        if (
          room.game.phase !== "SPINNING" ||
          room.game.spin?.spinId !== spinId
        ) {
          return; // closed or superseded meanwhile
        }
        // Timers may fire a hair early vs. the wall clock: never reveal
        // the result before the animation's end on the server clock.
        if (now() < at) return scheduleSettle(room, spinId, at);
        applyEvent(room, { type: "SETTLE", actor: "system", spinId });
      },
      Math.max(0, at - now()),
    );
  };

  // ── teardown ──

  const dropConnectionRecord = (connectionId: string) => {
    const conn = connections.get(connectionId);
    if (!conn) return;
    connections.delete(connectionId);
    rooms.get(conn.roomId)?.connections.delete(connectionId);
  };

  const teardownRoom = (room: Room) => {
    clearTimer(room.timers.settle);
    clearTimer(room.timers.hostAbsence);
    clearTimer(room.timers.expiry);
    clearTimer(room.timers.presence);
    clearTimer(room.timers.grace);
    room.timers = {
      settle: null,
      hostAbsence: null,
      expiry: null,
      presence: null,
      grace: null,
    };
    room.offline.clear();
    room.viewers.clear();
    room.onlineViewers = 0;
    room.hostConnections = [];
    roomsByHost.get(room.host.id)?.delete(room.id);
    const ids = [...room.connections];
    for (const id of ids) {
      dropConnectionRecord(id);
      transport.disconnect(id, "room_closed");
    }
    // Tombstone: late joiners learn the room is CLOSED, then it's freed.
    unref(
      setTimeout(() => {
        if (rooms.get(room.id) === room) rooms.delete(room.id);
      }, limits.closedRoomRetentionMs),
    );
  };

  // ── machine glue ──

  const runEffect = (room: Room, effect: MachineEffect) => {
    switch (effect.type) {
      case "SPIN_STARTED":
        broadcast(room, {
          event: LIVE_WS_EVENTS.SPIN_STARTED,
          payload: { ...sequenced(room), plan: effect.plan },
        });
        return;
      case "SCHEDULE_SETTLE":
        scheduleSettle(room, effect.spinId, effect.at);
        return;
      case "SPIN_SETTLED":
        broadcast(room, {
          event: LIVE_WS_EVENTS.SPIN_RESULT,
          payload: { ...sequenced(room), result: effect.result },
        });
        publish({
          type: "live.spin.settled",
          roomId: room.id,
          hostId: room.host.id,
          spinId: effect.result.spinId,
          winningIndex: effect.result.winningIndex,
          label: effect.result.segment.label,
          viewers: room.onlineViewers,
          at: now(),
        });
        return;
      case "CONFIG_UPDATED":
        broadcast(room, {
          event: LIVE_WS_EVENTS.CONFIG_UPDATED,
          payload: {
            ...sequenced(room),
            config: effect.config,
            configVersion: effect.configVersion,
            rotation: effect.rotation,
          },
        });
        return;
      case "RESET":
        broadcast(room, {
          event: LIVE_WS_EVENTS.RESET,
          payload: sequenced(room),
        });
        return;
      case "CLOSED":
        broadcast(room, {
          event: LIVE_WS_EVENTS.CLOSED,
          payload: { ...sequenced(room), reason: effect.reason },
        });
        publish({
          type: "live.room.closed",
          roomId: room.id,
          hostId: room.host.id,
          reason: effect.reason,
          spinCount: room.game.spinCount,
          peakViewers: room.peakViewers,
          at: now(),
        });
        teardownRoom(room);
        return;
    }
  };

  function applyEvent(
    room: Room,
    event: MachineEvent,
  ): Result<RouletteGameState> {
    const result = transition(room.game, event, {
      now: now(),
      random,
      newId,
      leadInMs: limits.leadInMs,
    });
    if (!result.ok) return result;
    room.game = result.state;
    for (const effect of result.effects) runEffect(room, effect);
    return ok(result.state);
  }

  // ── viewers ──

  const removeViewer = (room: Room, viewerId: string) => {
    if (!room.viewers.delete(viewerId)) return;
    room.offline.delete(viewerId);
    // Joined and left inside one presence window: never announced.
    if (!room.presence.joined.delete(viewerId)) room.presence.left++;
    markPresence(room);
  };

  const sweepGrace = (room: Room) => {
    room.timers.grace = null;
    const t = now();
    for (const [viewerId, offlineSince] of room.offline) {
      if (t - offlineSince < limits.reconnectGraceMs) break; // FIFO: rest is newer
      room.offline.delete(viewerId);
      if (room.viewers.get(viewerId)?.connectionId === null) {
        removeViewer(room, viewerId);
      }
    }
    scheduleGraceSweep(room);
  };

  function scheduleGraceSweep(room: Room): void {
    if (room.timers.grace || !isOpen(room)) return;
    const oldest = room.offline.values().next();
    if (oldest.done) return;
    room.timers.grace = setTimeout(
      () => sweepGrace(room),
      Math.max(0, oldest.value + limits.reconnectGraceMs - now()),
    );
  }

  const detachConnection = (
    conn: ConnectionRecord,
    { intentional }: { intentional: boolean },
  ) => {
    dropConnectionRecord(conn.id);
    const room = rooms.get(conn.roomId);
    if (!room || !isOpen(room)) return;

    if (conn.role === "host") {
      room.hostConnections = room.hostConnections.filter(
        (id) => id !== conn.id,
      );
      if (room.hostConnections.length === 0) scheduleHostAbsence(room);
      markPresence(room);
      return;
    }
    const viewer = conn.viewerId ? room.viewers.get(conn.viewerId) : undefined;
    if (!viewer || viewer.connectionId !== conn.id) return; // replaced already
    viewer.connectionId = null;
    room.onlineViewers--;
    if (intentional) {
      removeViewer(room, viewer.viewerId);
      return;
    }
    room.offline.set(viewer.viewerId, now());
    scheduleGraceSweep(room);
    markPresence(room);
  };

  /** Engine-initiated close: state first, then the socket. */
  const dropConnection = (connectionId: string, reason: KickReason) => {
    const conn = connections.get(connectionId);
    if (conn) detachConnection(conn, { intentional: false });
    transport.disconnect(connectionId, reason);
  };

  const roomForAccess = (roomId: string): Result<Room> => {
    const room = rooms.get(roomId);
    if (!room) return fail("ROOM_NOT_FOUND", "This roulette does not exist");
    if (!isOpen(room)) return fail("ROOM_CLOSED", "This roulette has ended");
    return ok(room);
  };

  // ── commands ──

  const dispatch = (
    room: Room,
    conn: ConnectionRecord,
    command: Record<string, unknown>,
  ): LiveAck => {
    const actor = conn.role;
    switch (command.type) {
      case "spin": {
        const r = applyEvent(room, { type: "SPIN", actor });
        if (!r.ok) return r;
        const plan = r.value.spin!;
        return ok({
          spinId: plan.spinId,
          startsAt: plan.startsAt,
          seq: r.value.version,
        });
      }
      case "reset": {
        const r = applyEvent(room, { type: "RESET", actor });
        return r.ok ? ok({ seq: r.value.version }) : r;
      }
      case "update_config": {
        const validation = validateRouletteConfig(command.config);
        if (!validation.ok) {
          return fail("INVALID_CONFIG", "Invalid roulette configuration", {
            details: validation.errors,
          });
        }
        const r = applyEvent(room, {
          type: "UPDATE_CONFIG",
          actor,
          config: validation.value,
        });
        return r.ok
          ? ok({
              configVersion: r.value.configVersion,
              seq: r.value.version,
              warnings: validation.warnings,
            })
          : r;
      }
      case "close": {
        const r = applyEvent(room, {
          type: "CLOSE",
          actor,
          reason: "host_closed",
        });
        return r.ok ? ok({ closed: true }) : r;
      }
      case "rotate_link": {
        room.linkVersion++;
        const joinToken = joinTokenFor(room);
        const payload = {
          roomId: room.id,
          linkVersion: room.linkVersion,
          joinToken,
          shareUrl: shareUrlFor(room.id, joinToken),
        };
        transport.broadcast(
          room.id,
          "hosts",
          { event: LIVE_WS_EVENTS.LINK_ROTATED, payload },
          { volatile: false },
        );
        return ok(payload);
      }
      case "list_participants": {
        const cursor =
          Number.isInteger(command.cursor) && (command.cursor as number) > 0
            ? (command.cursor as number)
            : 0;
        const limit = Number.isInteger(command.limit)
          ? Math.min(
              Math.max(command.limit as number, 1),
              limits.maxParticipantsPage,
            )
          : 50;
        const items: ParticipantPage["items"] = [];
        let index = 0;
        for (const v of room.viewers.values()) {
          if (index++ < cursor) continue;
          if (items.length >= limit) break;
          items.push({
            viewerId: v.viewerId,
            name: v.name,
            online: v.connectionId !== null,
            joinedAt: v.joinedAt,
          });
        }
        const next = cursor + items.length;
        const page: ParticipantPage = {
          items,
          total: room.viewers.size,
          nextCursor: next < room.viewers.size ? next : null,
        };
        return ok(page);
      }
      case "resync": {
        const known = command.knownConfigVersion;
        return ok(
          buildSnapshot(
            room,
            conn,
            typeof known === "number" ? known : undefined,
          ),
        );
      }
      default:
        return fail("BAD_REQUEST", "Unknown command");
    }
  };

  // ── public API ──

  const engine: LiveEngine = {
    limits,

    createRoom(input) {
      const host = validateHost(input?.host);
      if (!host.ok) return host;
      const validation = validateRouletteConfig(input.config);
      if (!validation.ok) {
        return fail("INVALID_CONFIG", "Invalid roulette configuration", {
          details: validation.errors,
        });
      }
      const owned = roomsByHost.get(host.value.id) ?? new Set<string>();
      if (owned.size >= limits.maxActiveRoomsPerHost) {
        return fail(
          "HOST_ROOM_LIMIT",
          `At most ${limits.maxActiveRoomsPerHost} live roulettes at once`,
        );
      }

      let roomId = newRoomId();
      while (rooms.has(roomId)) roomId = newRoomId();
      const createdAt = now();
      const room: Room = {
        id: roomId,
        host: host.value,
        createdAt,
        expiresAt: createdAt + limits.roomTtlMs,
        linkVersion: 1,
        game: createInitialGameState(roomId, validation.value),
        viewers: new Map(),
        connections: new Set(),
        hostConnections: [],
        onlineViewers: 0,
        peakViewers: 0,
        offline: new Map(),
        timers: {
          settle: null,
          hostAbsence: null,
          expiry: null,
          presence: null,
          grace: null,
        },
        presence: {
          joined: new Map(),
          left: 0,
          lastViewers: 0,
          lastHostOnline: false,
        },
        recentCommands: new Map(),
      };
      rooms.set(roomId, room);
      owned.add(roomId);
      roomsByHost.set(host.value.id, owned);

      room.timers.expiry = unref(
        setTimeout(() => {
          room.timers.expiry = null;
          if (isOpen(room)) {
            applyEvent(room, {
              type: "CLOSE",
              actor: "system",
              reason: "expired",
            });
          }
        }, limits.roomTtlMs),
      );
      // The creator's panel connects right away; if it never does, the
      // room doesn't linger for 12 hours.
      scheduleHostAbsence(room);

      publish({
        type: "live.room.created",
        roomId,
        hostId: host.value.id,
        mode: validation.value.mode,
        segmentCount: validation.value.segments.length,
        at: createdAt,
      });

      const joinToken = joinTokenFor(room);
      return ok({
        roomId,
        shareUrl: shareUrlFor(roomId, joinToken),
        joinToken,
        hostToken: tokens.sign({
          typ: "host",
          rid: roomId,
          hid: host.value.id,
          exp: room.expiresAt,
        }),
        expiresAt: room.expiresAt,
        config: validation.value,
        warnings: validation.warnings,
      });
    },

    issueHostToken(roomId, hostId) {
      const access = roomForAccess(roomId);
      if (!access.ok) return access;
      if (access.value.host.id !== hostId) {
        return fail("FORBIDDEN", "Only the creator controls this roulette");
      }
      const expiresAt = access.value.expiresAt;
      const joinToken = joinTokenFor(access.value);
      return ok({
        hostToken: tokens.sign({
          typ: "host",
          rid: roomId,
          hid: hostId,
          exp: expiresAt,
        }),
        expiresAt,
        shareUrl: shareUrlFor(roomId, joinToken),
        joinToken,
      });
    },

    closeRoom(roomId, hostId) {
      const access = roomForAccess(roomId);
      if (!access.ok) return access;
      if (access.value.host.id !== hostId) {
        return fail("FORBIDDEN", "Only the creator controls this roulette");
      }
      const r = applyEvent(access.value, {
        type: "CLOSE",
        actor: "host",
        reason: "host_closed",
      });
      return r.ok ? ok({ closed: true as const }) : r;
    },

    peek(joinToken) {
      const claims = tokens.verify(joinToken, "join");
      if (!claims.ok) return claims;
      const access = roomForAccess(claims.value.rid);
      if (!access.ok) return access;
      const room = access.value;
      if (claims.value.lv !== room.linkVersion) {
        return fail("LINK_REVOKED", "The creator replaced this link");
      }
      return ok({
        roomId: room.id,
        title: room.game.config.title,
        mode: room.game.config.mode,
        segmentCount: room.game.config.segments.length,
        host: {
          displayName: room.host.displayName,
          avatarUrl: room.host.avatarUrl,
          online: room.hostConnections.length > 0,
        },
        phase: room.game.phase,
        viewers: room.onlineViewers,
        expiresAt: room.expiresAt,
      });
    },

    admit({ auth, ip }) {
      if (!isRecord(auth)) return fail("BAD_REQUEST", "Missing credentials");
      const knownConfigVersion =
        typeof auth.knownConfigVersion === "number"
          ? auth.knownConfigVersion
          : undefined;

      const linkResult =
        auth.token !== undefined ? tokens.verifyAny(auth.token) : null;

      // Hosts are never throttled out of their own room.
      if (linkResult?.ok && linkResult.value.typ === "host") {
        const claims = linkResult.value;
        const access = roomForAccess(claims.rid);
        if (!access.ok) return access;
        if (access.value.host.id !== claims.hid) {
          return fail("FORBIDDEN", "Only the creator controls this roulette");
        }
        return ok({
          role: "host",
          roomId: claims.rid,
          hostId: claims.hid,
          knownConfigVersion,
        });
      }

      // Everyone else — valid or not — spends admission tokens first:
      // brute force and reconnect storms are both bounded here.
      const perIp = ipLimiter.take(ip || "unknown");
      if (!perIp.allowed) {
        return fail("RATE_LIMITED", "Too many attempts, retrying shortly", {
          retryAfterMs: perIp.retryAfterMs,
        });
      }
      const global = globalLimiter.take("*");
      if (!global.allowed) {
        return fail(
          "OVERLOADED",
          "Lots of people are joining, retrying shortly",
          {
            retryAfterMs: global.retryAfterMs,
          },
        );
      }

      // Reconnect as the same viewer (no name prompt).
      let resumeError: LiveError | null = null;
      if (auth.viewerToken !== undefined) {
        const viewer = tokens.verify(auth.viewerToken, "viewer");
        if (viewer.ok) {
          const access = roomForAccess(viewer.value.rid);
          if (!access.ok) return access;
          return ok({
            role: "viewer",
            roomId: viewer.value.rid,
            viewerId: viewer.value.vid,
            name: viewer.value.nm,
            knownConfigVersion,
          });
        }
        resumeError = viewer.error;
      }

      if (!linkResult) {
        return {
          ok: false,
          error: resumeError ?? {
            code: "INVALID_TOKEN",
            message: "Missing link",
          },
        };
      }
      if (!linkResult.ok) return linkResult;
      if (linkResult.value.typ !== "join") {
        return fail("INVALID_TOKEN", "Invalid link");
      }
      const claims = linkResult.value;
      const access = roomForAccess(claims.rid);
      if (!access.ok) return access;
      const room = access.value;
      if (claims.lv !== room.linkVersion) {
        return fail("LINK_REVOKED", "The creator replaced this link");
      }
      const name = validateParticipantName(auth.name, {
        reserved: [room.host.displayName],
      });
      if (!name.ok) return fail(name.code, name.message);
      if (room.viewers.size >= limits.maxViewersPerRoom) {
        return fail("ROOM_FULL", "This roulette is full");
      }
      return ok({
        role: "viewer",
        roomId: room.id,
        viewerId: null,
        name: name.value,
        knownConfigVersion,
      });
    },

    connect(connectionId, admission) {
      if (connections.has(connectionId)) {
        return fail("BAD_REQUEST", "Connection already registered");
      }
      const access = roomForAccess(admission.roomId);
      if (!access.ok) return access;
      const room = access.value;
      const conn: ConnectionRecord = {
        id: connectionId,
        roomId: room.id,
        role: admission.role,
        viewerId: null,
        violations: 0,
      };

      if (admission.role === "host") {
        room.hostConnections.push(connectionId);
        clearTimer(room.timers.hostAbsence);
        room.timers.hostAbsence = null;
        // Oldest host screen makes room (the creator is never locked out).
        while (room.hostConnections.length > limits.maxHostConnections) {
          const oldest = room.hostConnections.shift()!;
          dropConnectionRecord(oldest);
          transport.disconnect(oldest, "replaced");
        }
      } else {
        let viewer = admission.viewerId
          ? room.viewers.get(admission.viewerId)
          : undefined;
        if (viewer) {
          // Same person, new socket (reconnect, second tab): take over.
          room.offline.delete(viewer.viewerId);
          if (viewer.connectionId) {
            const previous = viewer.connectionId;
            dropConnectionRecord(previous);
            viewer.connectionId = null;
            room.onlineViewers--;
            transport.disconnect(previous, "replaced");
          }
        } else {
          if (room.viewers.size >= limits.maxViewersPerRoom) {
            return fail("ROOM_FULL", "This roulette is full");
          }
          viewer = {
            // A token outliving the grace window keeps its id and name.
            viewerId: admission.viewerId ?? newId("v"),
            name: admission.name,
            joinedAt: now(),
            connectionId: null,
          };
          room.viewers.set(viewer.viewerId, viewer);
          room.presence.joined.set(viewer.viewerId, viewer.name);
        }
        viewer.connectionId = connectionId;
        room.onlineViewers++;
        room.peakViewers = Math.max(room.peakViewers, room.onlineViewers);
        conn.viewerId = viewer.viewerId;
      }

      connections.set(connectionId, conn);
      room.connections.add(connectionId);
      markPresence(room);
      return ok({
        roomId: room.id,
        role: conn.role,
        snapshot: buildSnapshot(room, conn, admission.knownConfigVersion),
      });
    },

    disconnect(connectionId, opts) {
      const conn = connections.get(connectionId);
      if (conn)
        detachConnection(conn, { intentional: opts?.intentional ?? false });
    },

    handleCommand(connectionId, command) {
      try {
        const conn = connections.get(connectionId);
        if (!conn) return fail("FORBIDDEN", "Not connected to a roulette");
        const room = rooms.get(conn.roomId);
        if (!room)
          return fail("ROOM_NOT_FOUND", "This roulette does not exist");
        if (!isRecord(command) || !isLiveCommandType(command.type)) {
          return fail("BAD_REQUEST", "Unknown command");
        }
        if (!canRunCommand(conn.role, command.type)) {
          conn.violations++;
          if (conn.violations >= limits.maxViolations) {
            logger.warn(
              "live-engine: dropping connection (forbidden commands)",
              {
                roomId: room.id,
                role: conn.role,
              },
            );
            dropConnection(connectionId, "policy_violation");
          }
          return fail("FORBIDDEN", "Only the creator can control the roulette");
        }
        const rate = commandLimiter.take(connectionId);
        if (!rate.allowed) {
          return fail("RATE_LIMITED", "Slow down", {
            retryAfterMs: rate.retryAfterMs,
          });
        }
        const commandId =
          typeof command.commandId === "string" &&
          command.commandId.length > 0 &&
          command.commandId.length <= MAX_COMMAND_ID_LENGTH
            ? command.commandId
            : null;
        if (commandId) {
          const cached = room.recentCommands.get(commandId);
          if (cached) return cached; // retry of a command already applied
        }
        const ack = dispatch(room, conn, command);
        if (commandId) {
          room.recentCommands.set(commandId, ack);
          if (room.recentCommands.size > limits.commandDedupeSize) {
            const oldest = room.recentCommands.keys().next().value;
            if (oldest !== undefined) room.recentCommands.delete(oldest);
          }
        }
        return ack;
      } catch (err) {
        logger.error("live-engine: command failed", {
          error: (err as Error)?.message,
        });
        return fail("INTERNAL_ERROR", "Something went wrong");
      }
    },

    timeSync(t0) {
      return {
        t0: typeof t0 === "number" && Number.isFinite(t0) ? t0 : 0,
        serverTime: now(),
      };
    },

    bindTransport(next) {
      transport = next;
    },

    stats() {
      let openRooms = 0;
      let viewersOnline = 0;
      for (const room of rooms.values()) {
        if (isOpen(room)) openRooms++;
        viewersOnline += room.onlineViewers;
      }
      return {
        rooms: rooms.size,
        openRooms,
        connections: connections.size,
        viewersOnline,
      };
    },

    getRoomState(roomId) {
      return rooms.get(roomId)?.game ?? null;
    },

    dispose() {
      for (const room of rooms.values()) {
        clearTimer(room.timers.settle);
        clearTimer(room.timers.hostAbsence);
        clearTimer(room.timers.expiry);
        clearTimer(room.timers.presence);
        clearTimer(room.timers.grace);
      }
      rooms.clear();
      connections.clear();
      roomsByHost.clear();
    },
  };

  return engine;
}
