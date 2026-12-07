// ============================================================
// Roulette configuration — the two modes a host can pick:
//
//   colors  the host picks a list of colors; each color is a segment.
//   text    dynamic inputs with a `+` ("create slot") button; each
//           slot is a segment ("donate $1", "donate $2", … 100+).
//
// `validateRouletteConfig(unknown)` is the single gate for both the
// REST DTO (API) and the host's form (web): same rules, same paths
// (`slots[3]`) so the UI highlights the exact input that failed.
// ============================================================

import { assignPaletteColors, normalizeHexColor } from "./color";
import { ROULETTE_LIMITS, SPIN_TIMING } from "./constants";
import { codePointLength, hasVisibleCharacter, sanitizeText } from "./text";

export const ROULETTE_MODES = ["colors", "text"] as const;
export type RouletteMode = (typeof ROULETTE_MODES)[number];

/** A color slot: just the color, or the color with a caption. */
export type ColorSlotInput = string | { color: string; label?: string };
/** A text slot: just the text, or the text with a custom color. */
export type TextSlotInput = string | { text: string; color?: string };

export type RouletteConfigInput =
  | {
      mode: "colors";
      title?: string;
      colors: ColorSlotInput[];
      spinDurationMs?: number;
    }
  | {
      mode: "text";
      title?: string;
      slots: TextSlotInput[];
      spinDurationMs?: number;
    };

export interface RouletteSegment {
  /** Stable within a config version: `seg-<index>`. */
  id: string;
  /** Text mode: the slot text. Colors mode: caption or the hex code. */
  label: string;
  /** Normalized "#rrggbb". */
  color: string;
}

/** Normalized, trusted configuration (output of the validator). */
export interface RouletteConfig {
  mode: RouletteMode;
  title: string;
  segments: RouletteSegment[];
  spinDurationMs: number;
}

export type ConfigIssueCode =
  | "INVALID_TYPE"
  | "INVALID_MODE"
  | "TOO_FEW_SEGMENTS"
  | "TOO_MANY_SEGMENTS"
  | "EMPTY_LABEL"
  | "LABEL_TOO_LONG"
  | "INVALID_COLOR"
  | "TITLE_TOO_LONG"
  | "INVALID_DURATION";

export interface ConfigIssue {
  path: string;
  code: ConfigIssueCode;
  message: string;
}

export interface ConfigWarning {
  path: string;
  code: "ADJACENT_SAME_COLOR";
  message: string;
}

export type ConfigValidation =
  | { ok: true; value: RouletteConfig; warnings: ConfigWarning[] }
  | { ok: false; errors: ConfigIssue[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface IssueCollector {
  readonly issues: ConfigIssue[];
  add(path: string, code: ConfigIssueCode, message: string): void;
  readonly full: boolean;
}

function createIssueCollector(): IssueCollector {
  const issues: ConfigIssue[] = [];
  return {
    issues,
    add(path, code, message) {
      if (issues.length < ROULETTE_LIMITS.MAX_REPORTED_ERRORS) {
        issues.push({ path, code, message });
      }
    },
    get full() {
      return issues.length >= ROULETTE_LIMITS.MAX_REPORTED_ERRORS;
    },
  };
}

function readLabel(
  raw: unknown,
  path: string,
  issues: IssueCollector,
  { required }: { required: boolean },
): string | null {
  if (raw === undefined || raw === null) {
    if (required) issues.add(path, "EMPTY_LABEL", "This slot is empty");
    return required ? null : "";
  }
  if (typeof raw !== "string") {
    issues.add(path, "INVALID_TYPE", "Expected text");
    return null;
  }
  // Cheap bound before normalizing untrusted megabyte strings.
  if (raw.length > ROULETTE_LIMITS.MAX_LABEL_LENGTH * 8) {
    issues.add(path, "LABEL_TOO_LONG", "Text is too long");
    return null;
  }
  const label = sanitizeText(raw, "NFC");
  if (required && (label.length === 0 || !hasVisibleCharacter(label))) {
    issues.add(path, "EMPTY_LABEL", "This slot is empty");
    return null;
  }
  if (codePointLength(label) > ROULETTE_LIMITS.MAX_LABEL_LENGTH) {
    issues.add(
      path,
      "LABEL_TOO_LONG",
      `At most ${ROULETTE_LIMITS.MAX_LABEL_LENGTH} characters`,
    );
    return null;
  }
  return label;
}

function readColor(
  raw: unknown,
  path: string,
  issues: IssueCollector,
): string | null {
  const color = normalizeHexColor(raw);
  if (!color) issues.add(path, "INVALID_COLOR", "Expected a #RRGGBB color");
  return color;
}

function readSegmentList(
  list: unknown,
  path: string,
  issues: IssueCollector,
): unknown[] | null {
  if (!Array.isArray(list)) {
    issues.add(path, "INVALID_TYPE", "Expected a list");
    return null;
  }
  // Checked before touching any item: a 10M-item payload costs O(1).
  if (list.length > ROULETTE_LIMITS.MAX_SEGMENTS) {
    issues.add(
      path,
      "TOO_MANY_SEGMENTS",
      `At most ${ROULETTE_LIMITS.MAX_SEGMENTS} slots`,
    );
    return null;
  }
  if (list.length < ROULETTE_LIMITS.MIN_SEGMENTS) {
    issues.add(
      path,
      "TOO_FEW_SEGMENTS",
      `At least ${ROULETTE_LIMITS.MIN_SEGMENTS} slots`,
    );
    return null;
  }
  return list;
}

function readColorSegments(
  list: unknown[],
  issues: IssueCollector,
): RouletteSegment[] {
  const segments: RouletteSegment[] = [];
  list.forEach((item, i) => {
    if (issues.full) return;
    const path = `colors[${i}]`;
    const rawColor = isRecord(item) ? item.color : item;
    const color = readColor(rawColor, path, issues);
    const caption = isRecord(item)
      ? readLabel(item.label, `${path}.label`, issues, { required: false })
      : "";
    if (color === null || caption === null) return;
    segments.push({
      id: `seg-${i}`,
      label: caption || color.toUpperCase(),
      color,
    });
  });
  return segments;
}

function readTextSegments(
  list: unknown[],
  issues: IssueCollector,
): RouletteSegment[] {
  const palette = assignPaletteColors(list.length);
  const segments: RouletteSegment[] = [];
  list.forEach((item, i) => {
    if (issues.full) return;
    const path = `slots[${i}]`;
    const label = readLabel(
      isRecord(item) ? item.text : item,
      isRecord(item) ? `${path}.text` : path,
      issues,
      { required: true },
    );
    let color: string | null = palette[i]!;
    if (isRecord(item) && item.color !== undefined) {
      color = readColor(item.color, `${path}.color`, issues);
    }
    if (label === null || color === null) return;
    segments.push({ id: `seg-${i}`, label, color });
  });
  return segments;
}

function adjacentColorWarnings(segments: RouletteSegment[]): ConfigWarning[] {
  const warnings: ConfigWarning[] = [];
  const n = segments.length;
  for (let i = 0; i < n && warnings.length < 5; i++) {
    const next = (i + 1) % n;
    if (segments[i]!.color === segments[next]!.color) {
      warnings.push({
        path: `colors[${next}]`,
        code: "ADJACENT_SAME_COLOR",
        message: "Neighbouring segments share a color and look merged",
      });
    }
  }
  return warnings;
}

/**
 * Validates and normalizes an untrusted roulette configuration.
 * Collects every issue (up to MAX_REPORTED_ERRORS) instead of failing
 * on the first one, so a form can show all of them at once.
 */
export function validateRouletteConfig(input: unknown): ConfigValidation {
  const issues = createIssueCollector();
  if (!isRecord(input)) {
    issues.add("", "INVALID_TYPE", "Expected a roulette configuration");
    return { ok: false, errors: issues.issues };
  }

  const mode = input.mode;
  if (mode !== "colors" && mode !== "text") {
    issues.add("mode", "INVALID_MODE", 'Mode must be "colors" or "text"');
    return { ok: false, errors: issues.issues };
  }

  let title = "";
  if (input.title !== undefined) {
    if (typeof input.title !== "string") {
      issues.add("title", "INVALID_TYPE", "Expected text");
    } else if (input.title.length > ROULETTE_LIMITS.MAX_TITLE_LENGTH * 8) {
      issues.add("title", "TITLE_TOO_LONG", "Title is too long");
    } else {
      title = sanitizeText(input.title, "NFC");
      if (codePointLength(title) > ROULETTE_LIMITS.MAX_TITLE_LENGTH) {
        issues.add(
          "title",
          "TITLE_TOO_LONG",
          `At most ${ROULETTE_LIMITS.MAX_TITLE_LENGTH} characters`,
        );
      }
    }
  }

  let spinDurationMs: number = SPIN_TIMING.DEFAULT_DURATION_MS;
  if (input.spinDurationMs !== undefined) {
    const d = input.spinDurationMs;
    if (
      typeof d !== "number" ||
      !Number.isInteger(d) ||
      d < SPIN_TIMING.MIN_DURATION_MS ||
      d > SPIN_TIMING.MAX_DURATION_MS
    ) {
      issues.add(
        "spinDurationMs",
        "INVALID_DURATION",
        `Between ${SPIN_TIMING.MIN_DURATION_MS} and ${SPIN_TIMING.MAX_DURATION_MS} ms`,
      );
    } else {
      spinDurationMs = d;
    }
  }

  const listKey = mode === "colors" ? "colors" : "slots";
  const list = readSegmentList(input[listKey], listKey, issues);
  const segments = list
    ? mode === "colors"
      ? readColorSegments(list, issues)
      : readTextSegments(list, issues)
    : [];

  if (issues.issues.length > 0) return { ok: false, errors: issues.issues };

  return {
    ok: true,
    value: { mode, title, segments, spinDurationMs },
    warnings: mode === "colors" ? adjacentColorWarnings(segments) : [],
  };
}
