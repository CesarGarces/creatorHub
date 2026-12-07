// ============================================================
// Error codes of the live engine. They travel over the wire
// (acks and connect errors) so they are a public contract.
// ============================================================

export const LIVE_ERROR_CODES = [
  // Input
  "BAD_REQUEST",
  "INVALID_CONFIG",
  "INVALID_NAME",
  "NAME_RESERVED",
  // Access
  "INVALID_TOKEN",
  "TOKEN_EXPIRED",
  "LINK_REVOKED",
  "FORBIDDEN",
  // Room
  "ROOM_NOT_FOUND",
  "ROOM_CLOSED",
  "ROOM_FULL",
  "HOST_ROOM_LIMIT",
  // State machine
  "INVALID_TRANSITION",
  // Load
  "RATE_LIMITED",
  "OVERLOADED",
  "INTERNAL_ERROR",
] as const;

export type LiveErrorCode = (typeof LIVE_ERROR_CODES)[number];

export interface LiveError {
  code: LiveErrorCode;
  message: string;
  /** Client should retry after this delay (rate limiting / overload). */
  retryAfterMs?: number;
  /** Field-level details (config validation). */
  details?: ReadonlyArray<{ path: string; code: string; message: string }>;
}

export type Result<T, E = LiveError> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export function ok<T>(value: T): { ok: true; value: T } {
  return { ok: true, value };
}

export function fail(
  code: LiveErrorCode,
  message: string,
  extra: Omit<LiveError, "code" | "message"> = {},
): { ok: false; error: LiveError } {
  return { ok: false, error: { code, message, ...extra } };
}
