// ============================================================
// Client-side room state (browser-safe reducer).
//
// The web page keeps ONE ClientRoomState and feeds every server
// message through applyServerMessage(). The reducer enforces the
// ordering contract of protocol.ts:
//   - snapshot            replaces the state (unless older than it)
//   - seq = last + 1      applied
//   - seq <= last         ignored (duplicate / replay)
//   - seq >  last + 1     gap → needsResync (send {type:"resync"})
//   - presence            latest serverTime wins (volatile)
// ============================================================

import {
  LIVE_WS_EVENTS,
  type CloseReason,
  type LiveHostProfile,
  type LiveRole,
  type LiveServerMessage,
  type RoomPhase,
  type RoomSnapshot,
  type SpinResult,
} from "./protocol";
import type { RouletteConfig } from "./roulette-config";
import { normalizeDegrees, type SpinPlan } from "./spin-math";

export interface ClientRoomState {
  roomId: string;
  seq: number;
  phase: RoomPhase;
  host: LiveHostProfile & { online: boolean };
  configVersion: number;
  config: RouletteConfig | null;
  rotation: number;
  spin: SpinPlan | null;
  lastResult: SpinResult | null;
  spinCount: number;
  viewers: number;
  presenceAt: number;
  closedReason: CloseReason | null;
  expiresAt: number;
  you: {
    role: LiveRole;
    viewerId: string | null;
    name: string | null;
    viewerToken: string | null;
  };
  /** Host only: latest share link after a rotation. */
  shareUrl: string | null;
}

export interface ClientApply {
  state: ClientRoomState | null;
  /** Message changed the state. */
  applied: boolean;
  /** Client must send {type: "resync"} (gap, or config missing). */
  needsResync: boolean;
}

function fromSnapshot(
  snap: RoomSnapshot,
  previous: ClientRoomState | null,
): ClientRoomState {
  const config =
    snap.config ??
    (previous && previous.configVersion === snap.configVersion
      ? previous.config
      : null);
  return {
    roomId: snap.roomId,
    seq: snap.seq,
    phase: snap.phase,
    host: snap.host,
    configVersion: snap.configVersion,
    config,
    rotation: snap.rotation,
    spin: snap.spin,
    lastResult: snap.lastResult,
    spinCount: snap.spinCount,
    viewers: snap.viewers,
    presenceAt: snap.serverTime,
    closedReason: snap.closedReason,
    expiresAt: snap.expiresAt,
    you: snap.you,
    shareUrl: previous?.shareUrl ?? null,
  };
}

export function applyServerMessage(
  state: ClientRoomState | null,
  message: LiveServerMessage,
): ClientApply {
  const unchanged = (needsResync = false): ClientApply => ({
    state,
    applied: false,
    needsResync,
  });

  switch (message.event) {
    case LIVE_WS_EVENTS.SNAPSHOT: {
      const snap = message.payload;
      if (state && state.roomId === snap.roomId && snap.seq < state.seq) {
        return unchanged();
      }
      const next = fromSnapshot(snap, state);
      return { state: next, applied: true, needsResync: next.config === null };
    }
    case LIVE_WS_EVENTS.PRESENCE: {
      const p = message.payload;
      if (
        !state ||
        p.roomId !== state.roomId ||
        p.serverTime < state.presenceAt
      ) {
        return unchanged();
      }
      return {
        state: {
          ...state,
          viewers: p.viewers,
          presenceAt: p.serverTime,
          host: { ...state.host, online: p.hostOnline },
        },
        applied: true,
        needsResync: false,
      };
    }
    case LIVE_WS_EVENTS.LINK_ROTATED: {
      if (!state || message.payload.roomId !== state.roomId) return unchanged();
      return {
        state: { ...state, shareUrl: message.payload.shareUrl },
        applied: true,
        needsResync: false,
      };
    }
    default:
      break;
  }

  // Sequenced state events.
  const payload = message.payload;
  if (!state) return unchanged(true);
  if (payload.roomId !== state.roomId) return unchanged();
  if (payload.seq <= state.seq) return unchanged();
  if (payload.seq > state.seq + 1) return unchanged(true);

  const base = { ...state, seq: payload.seq };
  let next: ClientRoomState;
  switch (message.event) {
    case LIVE_WS_EVENTS.SPIN_STARTED:
      next = { ...base, phase: "SPINNING", spin: message.payload.plan };
      break;
    case LIVE_WS_EVENTS.SPIN_RESULT:
      next = {
        ...base,
        phase: "RESULT",
        spin: null,
        rotation: normalizeDegrees(message.payload.result.rotation),
        lastResult: message.payload.result,
        spinCount: state.spinCount + 1,
      };
      break;
    case LIVE_WS_EVENTS.CONFIG_UPDATED:
      next = {
        ...base,
        phase: "IDLE",
        config: message.payload.config,
        configVersion: message.payload.configVersion,
        rotation: message.payload.rotation,
        spin: null,
        lastResult: null,
      };
      break;
    case LIVE_WS_EVENTS.RESET:
      next = { ...base, phase: "IDLE", spin: null, lastResult: null };
      break;
    case LIVE_WS_EVENTS.CLOSED:
      next = {
        ...base,
        phase: "CLOSED",
        spin: null,
        closedReason: message.payload.reason,
      };
      break;
    default:
      return unchanged();
  }
  return { state: next, applied: true, needsResync: false };
}
