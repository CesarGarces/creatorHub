// ============================================================
// Viewer display name — the only thing a guest types to join.
// ============================================================

import { PARTICIPANT_NAME_LIMITS } from "./constants";
import { codePointLength, hasVisibleCharacter, sanitizeText } from "./text";

/** Names nobody may take: they would read as staff on the stream. */
const ALWAYS_RESERVED = ["host", "admin", "moderator", "mod", "system"];

export type NameValidation =
  | { ok: true; value: string }
  | { ok: false; code: "INVALID_NAME" | "NAME_RESERVED"; message: string };

function fold(value: string): string {
  return value.toLocaleLowerCase("en-US");
}

/**
 * Sanitizes and validates a guest name. `reserved` carries the host's
 * display name: a viewer can't call themself "Ibai" in Ibai's room.
 * Duplicate names between viewers are allowed — viewers are told apart
 * by their server-issued id, never by name.
 */
export function validateParticipantName(
  input: unknown,
  options: { reserved?: readonly string[] } = {},
): NameValidation {
  if (typeof input !== "string") {
    return { ok: false, code: "INVALID_NAME", message: "Enter a name" };
  }
  if (input.length > PARTICIPANT_NAME_LIMITS.MAX_LENGTH * 8) {
    return { ok: false, code: "INVALID_NAME", message: "Name is too long" };
  }
  const name = sanitizeText(input, "NFKC");
  const length = codePointLength(name);
  if (
    length < PARTICIPANT_NAME_LIMITS.MIN_LENGTH ||
    !hasVisibleCharacter(name)
  ) {
    return { ok: false, code: "INVALID_NAME", message: "Enter a name" };
  }
  if (length > PARTICIPANT_NAME_LIMITS.MAX_LENGTH) {
    return {
      ok: false,
      code: "INVALID_NAME",
      message: `At most ${PARTICIPANT_NAME_LIMITS.MAX_LENGTH} characters`,
    };
  }
  const folded = fold(name);
  const reserved = [
    ...ALWAYS_RESERVED,
    ...(options.reserved ?? []).map((r) => fold(sanitizeText(r, "NFKC"))),
  ];
  if (reserved.includes(folded)) {
    return {
      ok: false,
      code: "NAME_RESERVED",
      message: "This name is reserved",
    };
  }
  return { ok: true, value: name };
}
