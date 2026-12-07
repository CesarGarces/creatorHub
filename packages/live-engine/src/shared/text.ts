// ============================================================
// Untrusted text sanitizing (browser-safe, pure).
//
// Names and slot labels are shown on a creator's live stream, so
// they are normalized to defeat invisible / spoofed text:
//   - Unicode normalization (NFKC for names: "Ｉｂａｉ" → "Ibai").
//   - Control (Cc) and format (Cf) characters removed — zero-width
//     spaces, bidi overrides (U+202E "right-to-left" tricks)… —
//     except U+200D (ZWJ), needed by emoji sequences like 👨‍👩‍👧.
//   - Whitespace runs collapsed, ends trimmed.
// React renders text as text, so HTML is never interpreted; we do
// not escape here (that would double-escape on the client).
// ============================================================

const ZWJ = "\u200d";
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/gu;
const WHITESPACE_RUN = /\s+/gu;
const VISIBLE = /[\p{L}\p{N}\p{S}\p{P}]/u;

export function sanitizeText(input: string, form: "NFC" | "NFKC"): string {
  return input
    .normalize(form)
    .replace(CONTROL_OR_FORMAT, (ch) => (ch === ZWJ ? ch : ""))
    .replace(WHITESPACE_RUN, " ")
    .trim();
}

/** Length in code points (what a user perceives far better than UTF-16 units). */
export function codePointLength(value: string): number {
  let n = 0;
  for (const _ of value) n++;
  return n;
}

/** True when the text has at least one visible character. */
export function hasVisibleCharacter(value: string): boolean {
  return VISIBLE.test(value);
}
