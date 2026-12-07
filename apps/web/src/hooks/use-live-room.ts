"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import {
  applyServerMessage,
  createClockSync,
  LIVE_WS_EVENTS,
  reconnectDelay,
  RECONNECTABLE_KICKS,
  type ClientRoomState,
  type ClockSync,
  type KickReason,
  type LiveAck,
  type LiveCommand,
  type LiveError,
  type LiveHandshakeAuth,
  type LiveServerMessage,
  type PresencePayload,
  type RoomSnapshot,
  type TimeSyncAck,
} from "@creator-hub/live-engine/client";
import { liveSocketUrl } from "@/lib/live/sessions";

export type LiveStatus =
  | "idle"
  | "connecting"
  | "live"
  | "reconnecting"
  | "ended"
  | "failed";

/** Refusals that retrying can't fix: show them, stop. */
const TERMINAL_CODES = new Set<LiveError["code"]>([
  "BAD_REQUEST",
  "INVALID_TOKEN",
  "TOKEN_EXPIRED",
  "LINK_REVOKED",
  "FORBIDDEN",
  "ROOM_NOT_FOUND",
  "ROOM_CLOSED",
  "ROOM_FULL",
  "INVALID_NAME",
  "NAME_RESERVED",
]);

const SEQUENCED_EVENTS = [
  LIVE_WS_EVENTS.SPIN_STARTED,
  LIVE_WS_EVENTS.SPIN_RESULT,
  LIVE_WS_EVENTS.CONFIG_UPDATED,
  LIVE_WS_EVENTS.RESET,
  LIVE_WS_EVENTS.CLOSED,
] as const;

export interface JoinTicker {
  names: string[];
  overflow: number;
  /** Changes on every presence batch (React key / animation restart). */
  at: number;
}

export interface UseLiveRoomResult {
  status: LiveStatus;
  state: ClientRoomState | null;
  error: LiveError | null;
  kicked: KickReason | null;
  clock: ClockSync;
  joins: JoinTicker | null;
  command: (command: LiveCommand) => Promise<LiveAck>;
}

/**
 * One live room over the `/live` namespace (ARCHITECTURE.md §14j).
 *
 * - Ordered state through `applyServerMessage` (seq contract); a gap asks
 *   the server for a snapshot.
 * - Server clock estimated on connect and every 30 s (`live:time`), so
 *   `rotationAt(plan, clock.serverNow())` draws the same frame as everyone.
 * - Reconnects with jittered backoff, honouring the server's
 *   `retryAfterMs`; stops on refusals retrying can't fix, and on kicks
 *   that mean "don't come back" (another tab, room ended).
 * - A viewer's session token upgrades the handshake after the first
 *   snapshot: reconnects never ask for the name again.
 */
export function useLiveRoom(options: {
  /** null = don't connect yet (e.g. the guest hasn't typed a name). */
  auth: LiveHandshakeAuth | null;
  onViewerToken?: (token: string) => void;
}): UseLiveRoomResult {
  const { auth, onViewerToken } = options;
  const [status, setStatus] = useState<LiveStatus>("idle");
  const [state, setState] = useState<ClientRoomState | null>(null);
  const [error, setError] = useState<LiveError | null>(null);
  const [kicked, setKicked] = useState<KickReason | null>(null);
  const [joins, setJoins] = useState<JoinTicker | null>(null);
  const clock = useMemo(() => createClockSync(), []);

  const stateRef = useRef<ClientRoomState | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const authRef = useRef<LiveHandshakeAuth | null>(auth);
  const onViewerTokenRef = useRef(onViewerToken);
  onViewerTokenRef.current = onViewerToken;

  // Reconnect only when the caller changes WHO connects, not when the
  // hook upgrades its own handshake with the viewer token.
  const authKey = auth ? JSON.stringify(auth) : null;

  useEffect(() => {
    if (!authKey) {
      setStatus("idle");
      return;
    }
    authRef.current = JSON.parse(authKey) as LiveHandshakeAuth;
    let disposed = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let clockTimer: ReturnType<typeof setInterval> | undefined;
    let kickReason: KickReason | null = null;
    setError(null);
    setKicked(null);

    const socket = io(liveSocketUrl(), {
      transports: ["websocket"],
      autoConnect: false,
      reconnection: false, // our own backoff (server hints + full jitter)
      forceNew: true,
      auth: (cb) =>
        cb({
          ...authRef.current,
          knownConfigVersion: stateRef.current?.config
            ? stateRef.current.configVersion
            : undefined,
        }),
    });
    socketRef.current = socket;

    const apply = (message: LiveServerMessage) => {
      const result = applyServerMessage(stateRef.current, message);
      if (result.applied) {
        stateRef.current = result.state;
        setState(result.state);
        if (result.state?.phase === "CLOSED") setStatus("ended");
      }
      if (result.needsResync) resync();
    };

    const resync = () => {
      socket.timeout(8_000).emit(
        LIVE_WS_EVENTS.COMMAND,
        {
          type: "resync",
          knownConfigVersion: stateRef.current?.config
            ? stateRef.current.configVersion
            : undefined,
        },
        (err: Error | null, ack: LiveAck<RoomSnapshot>) => {
          if (!err && ack?.ok) {
            apply({ event: LIVE_WS_EVENTS.SNAPSHOT, payload: ack.value });
          }
        },
      );
    };

    const sampleClock = () => {
      const t0 = Date.now();
      socket
        .timeout(3_000)
        .emit(
          LIVE_WS_EVENTS.TIME_SYNC,
          t0,
          (err: Error | null, ack: TimeSyncAck) => {
            if (!err && ack) {
              clock.addSample({
                t0,
                serverTime: ack.serverTime,
                t1: Date.now(),
              });
            }
          },
        );
    };

    const scheduleReconnect = (retryAfterMs?: number) => {
      if (disposed) return;
      setStatus("reconnecting");
      clearTimeout(retryTimer);
      retryTimer = setTimeout(
        () => !disposed && socket.connect(),
        reconnectDelay(attempt++, { retryAfterMs }),
      );
    };

    socket.on("connect", () => {
      attempt = 0;
      kickReason = null;
      setStatus("live");
      setError(null);
      // A burst of samples first (best RTT wins), then a slow refresh.
      for (let i = 0; i < 5; i++) setTimeout(sampleClock, i * 150);
      clearInterval(clockTimer);
      clockTimer = setInterval(sampleClock, 30_000);
    });

    socket.on(LIVE_WS_EVENTS.SNAPSHOT, (payload: RoomSnapshot) => {
      apply({ event: LIVE_WS_EVENTS.SNAPSHOT, payload });
      const token = payload.you.viewerToken;
      if (token) {
        // Reconnects resume this identity (no name prompt, same seat).
        authRef.current = { token: authRef.current?.token, viewerToken: token };
        onViewerTokenRef.current?.(token);
      }
    });
    for (const event of SEQUENCED_EVENTS) {
      socket.on(event, (payload: unknown) =>
        apply({ event, payload } as LiveServerMessage),
      );
    }
    socket.on(LIVE_WS_EVENTS.PRESENCE, (payload: PresencePayload) => {
      apply({ event: LIVE_WS_EVENTS.PRESENCE, payload });
      if (payload.joined.length > 0) {
        setJoins({
          names: payload.joined,
          overflow: payload.joinedOverflow,
          at: payload.serverTime,
        });
      }
    });
    socket.on(LIVE_WS_EVENTS.LINK_ROTATED, (payload: unknown) =>
      apply({
        event: LIVE_WS_EVENTS.LINK_ROTATED,
        payload,
      } as LiveServerMessage),
    );
    socket.on(LIVE_WS_EVENTS.KICKED, ({ reason }: { reason: KickReason }) => {
      kickReason = reason;
      setKicked(reason);
    });
    socket.on(LIVE_WS_EVENTS.ERROR, (payload: LiveError) => setError(payload));

    socket.on("connect_error", (err: Error & { data?: LiveError }) => {
      const data = err.data;
      if (data && TERMINAL_CODES.has(data.code)) {
        setError(data);
        setStatus(data.code === "ROOM_CLOSED" ? "ended" : "failed");
        return;
      }
      setError(data ?? null);
      scheduleReconnect(data?.retryAfterMs);
    });

    socket.on("disconnect", (reason) => {
      clearInterval(clockTimer);
      if (disposed || reason === "io client disconnect") return;
      if (
        stateRef.current?.phase === "CLOSED" ||
        kickReason === "room_closed"
      ) {
        setStatus("ended");
        return;
      }
      if (kickReason && !RECONNECTABLE_KICKS.includes(kickReason)) {
        setStatus("failed");
        return;
      }
      scheduleReconnect();
    });

    setStatus("connecting");
    socket.connect();

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      clearInterval(clockTimer);
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [authKey, clock]);

  const command = useCallback(
    (cmd: LiveCommand) =>
      new Promise<LiveAck>((resolve) => {
        const socket = socketRef.current;
        if (!socket?.connected) {
          resolve({
            ok: false,
            error: { code: "INTERNAL_ERROR", message: "offline" },
          });
          return;
        }
        socket
          .timeout(8_000)
          .emit(
            LIVE_WS_EVENTS.COMMAND,
            cmd,
            (err: Error | null, ack: LiveAck) =>
              resolve(
                err
                  ? {
                      ok: false,
                      error: { code: "INTERNAL_ERROR", message: "timeout" },
                    }
                  : ack,
              ),
          );
      }),
    [],
  );

  return { status, state, error, kicked, clock, joins, command };
}
