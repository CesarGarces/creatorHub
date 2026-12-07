// ============================================================
// Transport seam. The engine never imports Socket.IO: it talks to a
// LiveTransport. Production binds Socket.IO (transports/socket-io.ts);
// tests bind an in-memory recorder. Swapping to uWebSockets.js or a
// Redis-adapter cluster only touches the binding.
// ============================================================

import type { KickReason, LiveServerMessage } from "../shared/protocol";

export type Audience = "all" | "hosts";

export interface SendOptions {
  /**
   * Volatile messages may be dropped for a connection that can't take
   * them right now (backpressure). Only for idempotent, self-healing
   * messages (presence carries absolute counts).
   */
  volatile: boolean;
}

export interface LiveTransport {
  /** To every connection of a room (or only its host connections). */
  broadcast(
    roomId: string,
    audience: Audience,
    message: LiveServerMessage,
    options: SendOptions,
  ): void;
  /** To one connection. */
  send(connectionId: string, message: LiveServerMessage): void;
  /** Close one connection (after already-queued messages). */
  disconnect(connectionId: string, reason: KickReason): void;
}

/** Channel names used by transports that have rooms/topics. */
export function roomChannel(roomId: string): string {
  return `live:room:${roomId}`;
}

export function hostChannel(roomId: string): string {
  return `live:room:${roomId}:hosts`;
}

export const NOOP_TRANSPORT: LiveTransport = {
  broadcast: () => {},
  send: () => {},
  disconnect: () => {},
};
