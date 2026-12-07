// ============================================================
// Socket.IO binding for the live engine — namespace `/live`.
//
//   const nsp = io.of(LIVE_NAMESPACE);
//   const live = attachLiveNamespace(nsp, engine, { trustProxy: true });
//
// Handshake
//   middleware   engine.admit(): tokens, rate limits, name. A refusal
//                reaches the client as `connect_error` with
//                `err.data = LiveError` (code, retryAfterMs…).
//   connection   engine.connect() registers the socket, joins its
//                channels and sends the first snapshot in the SAME
//                tick — no state event can slip between them.
//
// Backpressure
//   - presence goes out `volatile`: skipped for a socket whose
//     transport isn't writable (it carries absolute counts, the next
//     one repairs the gap);
//   - state events are reliable and rare (a few per spin);
//   - a periodic sweep kicks sockets whose outgoing buffer keeps
//     growing ("slow_consumer"): they reconnect and get ONE snapshot
//     instead of an unbounded backlog in server memory.
// Broadcasts use Socket.IO rooms: a packet is encoded once per
// broadcast, not once per socket.
// ============================================================

import type { Namespace, Socket } from "socket.io";
import type { LiveError } from "../shared/errors";
import { LIVE_WS_EVENTS, type KickReason } from "../shared/protocol";
import type { Admission, LiveEngine, LiveLogger } from "../runtime/live-engine";
import {
  hostChannel,
  roomChannel,
  type LiveTransport,
} from "../runtime/transport";

export interface LiveNamespaceOptions {
  /**
   * Read the client IP from the first X-Forwarded-For hop (behind a
   * trusted reverse proxy, e.g. Render — like `trust proxy: 1`).
   */
  trustProxy?: boolean;
  getClientIp?: (socket: Socket) => string;
  /** Outgoing packets a socket may have queued before being kicked. */
  maxBufferedPackets?: number;
  slowConsumerCheckMs?: number;
  logger?: LiveLogger;
}

export interface LiveNamespaceBinding {
  transport: LiveTransport;
  /** Runs the slow-consumer sweep now (also runs on an interval). */
  sweepSlowConsumers(): number;
  detach(): void;
}

/** Socket.IO server options recommended for `/live` traffic. */
export const LIVE_SOCKET_SERVER_OPTIONS = {
  transports: ["websocket"] as ("websocket" | "polling")[],
  // Payloads are small and broadcast to thousands: compression costs
  // more CPU than it saves bandwidth.
  perMessageDeflate: false,
  // Largest legit message: update_config with 1,000 slots × 80 emoji
  // (4 bytes each) + custom colors ≈ 342 KB.
  maxHttpBufferSize: 512 * 1024,
  pingInterval: 20_000,
  pingTimeout: 20_000,
};

interface LiveSocketData {
  liveAdmission?: Admission;
}

function clientIp(socket: Socket, trustProxy: boolean): string {
  if (trustProxy) {
    const header = socket.handshake.headers["x-forwarded-for"];
    const first = (Array.isArray(header) ? header[0] : header)
      ?.split(",")[0]
      ?.trim();
    if (first) return first;
  }
  return socket.handshake.address;
}

function bufferedPackets(socket: Socket): number {
  const conn = socket.conn as unknown as { writeBuffer?: unknown[] };
  return Array.isArray(conn?.writeBuffer) ? conn.writeBuffer.length : 0;
}

export function attachLiveNamespace(
  nsp: Namespace,
  engine: LiveEngine,
  options: LiveNamespaceOptions = {},
): LiveNamespaceBinding {
  const maxBuffered = options.maxBufferedPackets ?? 256;
  const getIp =
    options.getClientIp ??
    ((socket: Socket) => clientIp(socket, options.trustProxy ?? false));

  /**
   * Tells the client why, stops room broadcasts to it at once, and
   * closes one macrotask later: a kick raised while handling this
   * socket's own command (host "close" → room_closed, 5th forbidden
   * command → policy_violation) must not swallow that command's ack.
   */
  const kick = (socket: Socket, reason: KickReason) => {
    socket.emit(LIVE_WS_EVENTS.KICKED, { reason });
    for (const channel of socket.rooms) {
      if (channel !== socket.id) socket.leave(channel);
    }
    setImmediate(() => socket.disconnect(true));
  };

  const transport: LiveTransport = {
    broadcast(roomId, audience, message, { volatile }) {
      const channel =
        audience === "hosts" ? hostChannel(roomId) : roomChannel(roomId);
      const target = volatile ? nsp.volatile.to(channel) : nsp.to(channel);
      target.emit(message.event, message.payload);
    },
    send(connectionId, message) {
      nsp.sockets.get(connectionId)?.emit(message.event, message.payload);
    },
    disconnect(connectionId, reason) {
      const socket = nsp.sockets.get(connectionId);
      if (socket) kick(socket, reason);
    },
  };
  engine.bindTransport(transport);

  nsp.use((socket, next) => {
    const result = engine.admit({
      auth: socket.handshake.auth,
      ip: getIp(socket),
    });
    if (!result.ok) {
      const err = new Error(result.error.message) as Error & {
        data?: LiveError;
      };
      err.data = result.error;
      return next(err);
    }
    (socket.data as LiveSocketData).liveAdmission = result.value;
    next();
  });

  const onConnection = (socket: Socket) => {
    const admission = (socket.data as LiveSocketData).liveAdmission;
    if (!admission) {
      socket.disconnect(true);
      return;
    }
    const result = engine.connect(socket.id, admission);
    if (!result.ok) {
      // Lost a race after the handshake (room filled up / closed).
      socket.emit(LIVE_WS_EVENTS.ERROR, result.error);
      socket.disconnect(true);
      return;
    }
    const { roomId, role, snapshot } = result.value;
    socket.join(roomChannel(roomId));
    if (role === "host") socket.join(hostChannel(roomId));
    socket.emit(LIVE_WS_EVENTS.SNAPSHOT, snapshot);

    socket.on(LIVE_WS_EVENTS.COMMAND, (command: unknown, ack: unknown) => {
      if (typeof ack !== "function") return; // commands are always acked
      ack(engine.handleCommand(socket.id, command));
    });
    socket.on(LIVE_WS_EVENTS.TIME_SYNC, (t0: unknown, ack: unknown) => {
      if (typeof ack === "function") ack(engine.timeSync(t0));
    });
    socket.on("disconnect", (reason) => {
      engine.disconnect(socket.id, {
        intentional: reason === "client namespace disconnect",
      });
    });
  };
  nsp.on("connection", onConnection);

  const sweepSlowConsumers = (): number => {
    let kicked = 0;
    for (const socket of nsp.sockets.values()) {
      if (bufferedPackets(socket) > maxBuffered) {
        options.logger?.warn("live-engine: slow consumer disconnected", {
          socketId: socket.id,
        });
        kick(socket, "slow_consumer");
        kicked++;
      }
    }
    return kicked;
  };
  const sweepTimer = setInterval(
    sweepSlowConsumers,
    options.slowConsumerCheckMs ?? 5_000,
  );
  sweepTimer.unref?.();

  return {
    transport,
    sweepSlowConsumers,
    detach() {
      clearInterval(sweepTimer);
      nsp.off("connection", onConnection);
    },
  };
}
