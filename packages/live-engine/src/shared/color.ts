// ============================================================
// Color helpers (browser-safe, pure).
// ============================================================

/**
 * Wheel palette for text mode, taken from the platform's design
 * tokens (apps/web globals.css: primary, secondary, warning, error)
 * plus complementary hues so neighbouring segments stay distinct.
 */
export const WHEEL_PALETTE = [
  "#00bbd9", // --color-primary
  "#8b5cf6",
  "#22c55e", // --color-secondary
  "#f59e0b", // --color-warning
  "#ec4899",
  "#3b82f6",
  "#f97316",
  "#f87171", // --color-error
] as const;

/** Label colors: the design system's background and text tokens. */
export const LABEL_DARK = "#0b0f19";
export const LABEL_LIGHT = "#f1f5f9";

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** "#ABC" / "abc" / "#AABBCC" → "#aabbcc"; anything else → null. */
export function normalizeHexColor(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const match = HEX_RE.exec(input.trim());
  if (!match) return null;
  let hex = match[1]!.toLowerCase();
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((c) => c + c)
      .join("");
  }
  return `#${hex}`;
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a normalized "#rrggbb" color. */
export function relativeLuminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio between two normalized colors (1..21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Label color with the best contrast on a segment background. */
export function readableTextColor(background: string): string {
  return contrastRatio(background, LABEL_DARK) >=
    contrastRatio(background, LABEL_LIGHT)
    ? LABEL_DARK
    : LABEL_LIGHT;
}

/**
 * Colors for `count` segments cycling through `palette`, such that no
 * two neighbours share a color — including the last and the first
 * segment, which touch on a circle.
 */
export function assignPaletteColors(
  count: number,
  palette: readonly string[] = WHEEL_PALETTE,
): string[] {
  if (palette.length < 3) {
    throw new Error("assignPaletteColors needs at least 3 palette colors");
  }
  const colors: string[] = [];
  for (let i = 0; i < count; i++) colors.push(palette[i % palette.length]!);
  if (count > 2 && colors[count - 1] === colors[0]) {
    const before = colors[count - 2];
    colors[count - 1] = palette.find((c) => c !== before && c !== colors[0])!;
  }
  return colors;
}
