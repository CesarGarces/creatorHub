import { describe, expect, it } from "vitest";
import { contrastRatio, LABEL_DARK, LABEL_LIGHT } from "../shared/color";
import {
  validateRouletteConfig,
  type RouletteConfig,
} from "../shared/roulette-config";
import {
  computeWheelLayout,
  MIN_LABEL_FONT_PX,
  segmentPath,
} from "../shared/wheel-layout";
import { textConfig } from "./helpers/fixtures";

const SIZES = [2, 3, 6, 12, 24, 50, 100, 200, 500, 1000];

describe("wheel layout — proportions adapt to the slot count", () => {
  it.each(SIZES)(
    "%i segments tile the full circle in equal, contiguous slices",
    (n) => {
      const layout = computeWheelLayout(textConfig(n));
      expect(layout.segmentCount).toBe(n);
      expect(layout.segmentAngle).toBeCloseTo(360 / n, 10);
      expect(layout.segments[0]!.startAngle).toBe(0);
      expect(layout.segments.at(-1)!.endAngle).toBeCloseTo(360, 9);
      layout.segments.forEach((s, i) => {
        expect(s.endAngle - s.startAngle).toBeCloseTo(360 / n, 9);
        if (i > 0)
          expect(s.startAngle).toBeCloseTo(layout.segments[i - 1]!.endAngle, 9);
        expect(s.centerAngle).toBeCloseTo((s.startAngle + s.endAngle) / 2, 9);
      });
    },
  );

  it("label size never grows as slots are added, and labels hide when unreadable", () => {
    const layouts = SIZES.map((n) =>
      computeWheelLayout(textConfig(n), { diameter: 600 }),
    );
    for (let i = 1; i < layouts.length; i++) {
      expect(layouts[i]!.labels.fontSize).toBeLessThanOrEqual(
        layouts[i - 1]!.labels.fontSize,
      );
    }
    const few = computeWheelLayout(textConfig(6));
    expect(few.labels.visible).toBe(true);
    expect(few.segments.every((s) => s.displayLabel !== null)).toBe(true);

    const many = computeWheelLayout(textConfig(1000));
    expect(many.labels.visible).toBe(false);
    expect(many.labels.fontSize).toBeLessThan(MIN_LABEL_FONT_PX);
    expect(many.segments.every((s) => s.displayLabel === null)).toBe(true);
    expect(many.separators).toBe(false);
  });

  it("a bigger render (OBS 1080p) keeps labels where a phone can't", () => {
    const phone = computeWheelLayout(textConfig(150), { diameter: 320 });
    const obs = computeWheelLayout(textConfig(150), { diameter: 1800 });
    expect(phone.labels.visible).toBe(false);
    expect(obs.labels.visible).toBe(true);
  });

  it("truncates long labels to what fits, with an ellipsis", () => {
    const r = validateRouletteConfig({
      mode: "text",
      slots: [
        "a".repeat(80),
        "short",
        ...Array.from({ length: 30 }, (_, i) => `s${i}`),
      ],
    });
    if (!r.ok) throw new Error();
    const layout = computeWheelLayout(r.value);
    const long = layout.segments[0]!.displayLabel!;
    expect(Array.from(long).length).toBeLessThanOrEqual(layout.labels.maxChars);
    expect(long.endsWith("…")).toBe(true);
    expect(layout.segments[1]!.displayLabel).toBe("short");
  });

  it("colors mode shows captions but not auto-generated hex labels", () => {
    const r = validateRouletteConfig({
      mode: "colors",
      colors: ["#ff0000", { color: "#000000", label: "Negro" }],
    });
    if (!r.ok) throw new Error();
    const layout = computeWheelLayout(r.value as RouletteConfig);
    expect(layout.segments[0]!.displayLabel).toBeNull();
    expect(layout.segments[1]!.displayLabel).toBe("Negro");
  });

  it("picks the label color with the best contrast on each segment", () => {
    const layout = computeWheelLayout(textConfig(8));
    for (const s of layout.segments) {
      const other = s.textColor === LABEL_DARK ? LABEL_LIGHT : LABEL_DARK;
      expect(contrastRatio(s.color, s.textColor)).toBeGreaterThanOrEqual(
        contrastRatio(s.color, other),
      );
    }
  });

  it("builds SVG slice paths (half circles included)", () => {
    expect(segmentPath(100, 100, 100, 0, 180)).toBe(
      "M 100 100 L 100 0 A 100 100 0 0 1 100 200 Z",
    );
    expect(segmentPath(100, 100, 100, 0, 270)).toContain(" 0 1 1 ");
  });
});
