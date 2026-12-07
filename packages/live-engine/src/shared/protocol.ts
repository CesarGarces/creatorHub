// ============================================================
// Live protocol — the wire contract between the live engine and
// the browsers (host control panel, OBS overlay, viewers).
//
// Transport: Socket.IO namespace `/live` (separate from the JWT-only
// AppGateway: viewers have no platform account).
//
// Delivery classes
//   state events   reliable, ordered, numbered with a per-room `seq`.
//                  A client applies seq = last + 1, drops seq <= last
//                  (duplicates) and asks for a snapshot on a gap.
//   presence       volatile (may be dropped under backpressure), not
//                  numbered, carries absolute counts — the next one
//                  repairs any loss.
// ============================================================

import type { SpinEasing } from "./constants";
import type { LiveError, Result } from "./errors";
import type { RouletteConfig, RouletteSegment } from "./roulette-config";
import type { SpinPlan } from "./spin-math";

export const LIVE_NAMESPACE = "/live";

export const LIVE_ROLES = ["host", "viewer"] as const;
export type LiveRole = (typeof LIVE_ROLES)[number];

// ─── Game state (shared by server machine and clients) ────────

/**
 * Same shape as the platform's tool-job machine
 * (IDLE → GENERATING → REVEALING → READY):
 *
 *   IDLE ──spin──▶ SPINNING ──settle──▶ RESULT ──spin──▶ SPINNING …
 *     ▲                                   │
 *     └──────────── reset / update_config ┘
 *   any ──close──▶ CLOSED (terminal)
 */
export const ROOM_PHASES = ["IDLE", "SPINNING", "RESULT", "CLOSED"] as const;
export type RoomPhase = (typeof ROOM_PHASES)[number];

export const CLOSE_REASONS = [
  "host_closed",
  "expired",
  "host_timeout",
] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

export interface SpinResult {
  spinId: string;
  winningIndex: number;
  segment: RouletteSegment;
  /** Wheel rest angle (deg, normalized) — identical on every screen. */
  rotation: number;
  settledAt: number;
}

export interface LiveHostProfile {
  displayName: string;
  avatarUrl: string | null;
}

// ─── Client → server ──────────────────────────────────────────

/** `io(url + "/live", { auth })` — read once, at connection time. */
export interface LiveHandshakeAuth {
  /** Host control token, or the join token from the share link. */
  token?: string;
  /** Viewer session token: reconnect without typing the name again. */
  viewerToken?: string;
  /** Viewer display name (first join with a link token). */
  name?: string;
  /** Config version the client has cached: the snapshot omits it if equal. */
  knownConfigVersion?: number;
}

export type LiveCommand =
  | { type: "spin"; commandId?: string }
  | { type: "reset"; commandId?: string }
  | { type: "update_config"; config: unknown; commandId?: string }
  | { type: "close"; commandId?: string }
  | { type: "rotate_link"; commandId?: string }
  | { type: "list_participants"; cursor?: number; limit?: number }
  | { type: "resync"; knownConfigVersion?: number };

export type LiveCommandType = LiveCommand["type"];

/**
 * Permission boundary. The role is bound to the connection from a
 * verified token at handshake — never read from a command payload.
 * Viewers are strictly read-only: they may only ask for a snapshot.
 */
export const COMMAND_PERMISSIONS: Readonly<
  Record<LiveCommandType, readonly LiveRole[]>
> = {
  spin: ["host"],
  reset: ["host"],
  update_config: ["host"],
  close: ["host"],
  rotate_link: ["host"],
  list_participants: ["host"],
  resync: ["host", "viewer"],
};

export function isLiveCommandType(value: unknown): value is LiveCommandType {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(COMMAND_PERMISSIONS, value)
  );
}

export function canRunCommand(role: LiveRole, type: LiveCommandType): boolean {
  return COMMAND_PERMISSIONS[type].includes(role);
}

// ─── Server → client ──────────────────────────────────────────

export const LIVE_WS_EVENTS = {
  // client → server (with ack)
  COMMAND: "live:command",
  TIME_SYNC: "live:time",
  // server → client
  SNAPSHOT: "live:snapshot",
  SPIN_STARTED: "live:spin_started",
  SPIN_RESULT: "live:spin_result",
  CONFIG_UPDATED: "live:config_updated",
  RESET: "live:reset",
  CLOSED: "live:closed",
  PRESENCE: "live:presence",
  /** Host connections only. */
  LINK_ROTATED: "live:link_rotated",
  /** Connection-level error after the handshake (payload: LiveError). */
  ERROR: "live:error",
  /** Sent right before the server closes a connection (see KICK_REASONS). */
  KICKED: "live:kicked",
} as const;

/**
 * Why the server closed a connection — tells the client whether to
 * reconnect (RECONNECTABLE_KICKS) or stop (another tab took over, the
 * room ended, or the client misbehaved).
 */
export const KICK_REASONS = [
  "replaced",
  "room_closed",
  "policy_violation",
  "slow_consumer",
] as const;
export type KickReason = (typeof KICK_REASONS)[number];
export const RECONNECTABLE_KICKS: readonly KickReason[] = ["slow_consumer"];

interface Sequenced {
  roomId: string;
  seq: number;
  serverTime: number;
}

export interface RoomSnapshot extends Sequenced {
  phase: RoomPhase;
  host: LiveHostProfile & { online: boolean };
  configVersion: number;
  /** null when the client announced it already has `configVersion`. */
  config: RouletteConfig | null;
  /** Wheel rest angle (deg) when not spinning. */
  rotation: number;
  /** Active spin (phase SPINNING): render rotationAt(spin, serverNow). */
  spin: SpinPlan | null;
  lastResult: SpinResult | null;
  spinCount: number;
  viewers: number;
  closedReason: CloseReason | null;
  expiresAt: number;
  you: {
    role: LiveRole;
    viewerId: string | null;
    name: string | null;
    /** Viewers: keep it (sessionStorage) to reconnect as the same person. */
    viewerToken: string | null;
  };
}

export interface SpinStartedPayload extends Sequenced {
  plan: SpinPlan;
}
export interface SpinResultPayload extends Sequenced {
  result: SpinResult;
}
export interface ConfigUpdatedPayload extends Sequenced {
  config: RouletteConfig;
  configVersion: number;
  rotation: number;
}
export type ResetPayload = Sequenced;
export interface ClosedPayload extends Sequenced {
  reason: CloseReason;
}

export interface PresencePayload {
  roomId: string;
  serverTime: number;
  viewers: number;
  hostOnline: boolean;
  /** Names that joined since the previous presence event (ticker). */
  joined: string[];
  /** Joins not listed in `joined` (bursts are summarized). */
  joinedOverflow: number;
  left: number;
}

export interface LinkRotatedPayload {
  roomId: string;
  linkVersion: number;
  joinToken: string;
  shareUrl: string;
}

export type LiveServerMessage =
  | { event: typeof LIVE_WS_EVENTS.SNAPSHOT; payload: RoomSnapshot }
  | { event: typeof LIVE_WS_EVENTS.SPIN_STARTED; payload: SpinStartedPayload }
  | { event: typeof LIVE_WS_EVENTS.SPIN_RESULT; payload: SpinResultPayload }
  | {
      event: typeof LIVE_WS_EVENTS.CONFIG_UPDATED;
      payload: ConfigUpdatedPayload;
    }
  | { event: typeof LIVE_WS_EVENTS.RESET; payload: ResetPayload }
  | { event: typeof LIVE_WS_EVENTS.CLOSED; payload: ClosedPayload }
  | { event: typeof LIVE_WS_EVENTS.PRESENCE; payload: PresencePayload }
  | { event: typeof LIVE_WS_EVENTS.LINK_ROTATED; payload: LinkRotatedPayload };

export type SequencedMessage = Extract<
  LiveServerMessage,
  { payload: { seq: number } }
>;

// ─── Acks ─────────────────────────────────────────────────────

export type LiveAck<T = unknown> = Result<T, LiveError>;

export interface ParticipantSummary {
  viewerId: string;
  name: string;
  online: boolean;
  joinedAt: number;
}

export interface ParticipantPage {
  items: ParticipantSummary[];
  total: number;
  nextCursor: number | null;
}

export interface TimeSyncAck {
  t0: number;
  serverTime: number;
}

/** Re-exported so clients can check the plan's curve is one they know. */
export type { SpinEasing };
