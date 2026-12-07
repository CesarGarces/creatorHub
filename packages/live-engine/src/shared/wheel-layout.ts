// ============================================================
// Wheel layout — segment proportions and label policy derived from
// the number of segments, so the wheel adapts by itself from 2 to
// 1,000 slots. Pure and shared: the host's preview, the OBS overlay
// and every viewer compute the very same wheel.
//
// Angles are degrees clockwise from 12 o'clock at rotation 0 (the
// same convention as spin-math.ts).
// ============================================================

import { readableTextColor } from "./color";
import type { RouletteConfig } from "./roulette-config";

export interface WheelLayoutOptions {
  /** Rendered diameter in px (labels are sized for it). Default 600. */
  diameter?: number;
}

export interface WheelSegmentLayout {
  index: number;
  id: string;
  label: string;
  color: string;
  textColor: string;
  startAngle: number;
  endAngle: number;
  centerAngle: number;
  /** Label to draw on the wheel (truncated), or null when hidden. */
  displayLabel: string | null;
}

export interface WheelLayout {
  segmentCount: number;
  segmentAngle: number;
  diameter: number;
  labels: {
    visible: boolean;
    /** Text runs along the radius (reads from the hub outwards). */
    orientation: "radial";
    fontSize: number;
    maxChars: number;
    /** Radius (px) where label text starts / ends. */
    innerRadius: number;
    outerRadius: number;
  };
  /** Thin separators between segments; off when they would be a blur. */
  separators: boolean;
  segments: WheelSegmentLayout[];
}

/** Below this size labels are unreadable on a stream: hide them. */
export const MIN_LABEL_FONT_PX = 9;
const MAX_LABEL_FONT_RATIO = 0.085; // of the radius
const LABEL_INNER = 0.26; // of the radius (leaves room for the hub)
const LABEL_OUTER = 0.92;
const AVG_GLYPH_WIDTH = 0.58; // em
const MAX_SEPARATED_SEGMENTS = 180;

function truncate(label: string, maxChars: number): string {
  const chars = Array.from(label);
  if (chars.length <= maxChars) return label;
  if (maxChars <= 1) return "…";
  return `${chars
    .slice(0, maxChars - 1)
    .join("")
    .trimEnd()}…`;
}

export function computeWheelLayout(
  config: Pick<RouletteConfig, "mode" | "segments">,
  options: WheelLayoutOptions = {},
): WheelLayout {
  const diameter = options.diameter ?? 600;
  const radius = diameter / 2;
  const n = config.segments.length;
  const angle = 360 / n;

  // Font size: bounded by the segment's width at the middle of the
  // label band and by a share of the radius on wheels with few slots.
  const midRadius = radius * ((LABEL_INNER + LABEL_OUTER) / 2);
  const arcWidth = (2 * Math.PI * midRadius) / n;
  const fontSize =
    Math.round(Math.min(arcWidth * 0.62, radius * MAX_LABEL_FONT_RATIO) * 10) /
    10;
  const bandLength = radius * (LABEL_OUTER - LABEL_INNER);
  const maxChars = Math.max(
    0,
    Math.floor(bandLength / (fontSize * AVG_GLYPH_WIDTH)),
  );
  const visible = fontSize >= MIN_LABEL_FONT_PX && maxChars >= 3;

  const segments = config.segments.map((segment, index) => {
    // Colors mode shows only real captions, not the auto "#RRGGBB".
    const hasText =
      config.mode === "text" || segment.label !== segment.color.toUpperCase();
    return {
      index,
      id: segment.id,
      label: segment.label,
      color: segment.color,
      textColor: readableTextColor(segment.color),
      startAngle: index * angle,
      endAngle: (index + 1) * angle,
      centerAngle: (index + 0.5) * angle,
      displayLabel:
        visible && hasText ? truncate(segment.label, maxChars) : null,
    };
  });

  return {
    segmentCount: n,
    segmentAngle: angle,
    diameter,
    labels: {
      visible,
      orientation: "radial",
      fontSize,
      maxChars,
      innerRadius: radius * LABEL_INNER,
      outerRadius: radius * LABEL_OUTER,
    },
    separators: n <= MAX_SEPARATED_SEGMENTS,
    segments,
  };
}

/** Point on a circle for an angle clockwise from 12 o'clock. */
export function polarPoint(
  cx: number,
  cy: number,
  r: number,
  angleDeg: number,
): { x: number; y: number } {
  const a = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
}

/** SVG path ("pie slice") of a segment. */
export function segmentPath(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  const start = polarPoint(cx, cy, r, startAngle);
  const end = polarPoint(cx, cy, r, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  const f = (v: number) => Number(v.toFixed(3));
  return `M ${f(cx)} ${f(cy)} L ${f(start.x)} ${f(start.y)} A ${f(r)} ${f(r)} 0 ${largeArc} 1 ${f(end.x)} ${f(end.y)} Z`;
}
