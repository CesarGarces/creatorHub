import { describe, expect, it } from "vitest";
import { ROULETTE_LIMITS, SPIN_TIMING } from "../shared/constants";
import { WHEEL_PALETTE } from "../shared/color";
import { validateRouletteConfig } from "../shared/roulette-config";
import { textSlots } from "./helpers/fixtures";

function expectValid(input: unknown) {
  const r = validateRouletteConfig(input);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r;
}

function expectErrors(input: unknown) {
  const r = validateRouletteConfig(input);
  if (r.ok) throw new Error("expected errors");
  return r.errors;
}

describe("roulette config — colors mode", () => {
  it("turns each picked color into a segment (normalized hex)", () => {
    const { value } = expectValid({
      mode: "colors",
      colors: ["#E53935", "0f0", "#1e88e5"],
    });
    expect(value.mode).toBe("colors");
    expect(value.segments).toEqual([
      { id: "seg-0", label: "#E53935", color: "#e53935" },
      { id: "seg-1", label: "#00FF00", color: "#00ff00" },
      { id: "seg-2", label: "#1E88E5", color: "#1e88e5" },
    ]);
  });

  it("accepts captions per color", () => {
    const { value } = expectValid({
      mode: "colors",
      colors: [
        { color: "#ff0000", label: "Rojo" },
        { color: "#000000", label: "  Negro " },
      ],
    });
    expect(value.segments.map((s) => s.label)).toEqual(["Rojo", "Negro"]);
  });

  it("allows repeated colors (red/black/red/black) and warns when neighbours merge", () => {
    const ok = expectValid({
      mode: "colors",
      colors: ["#f00", "#000", "#f00", "#000"],
    });
    expect(ok.warnings).toEqual([]);
    const merged = expectValid({
      mode: "colors",
      colors: ["#f00", "#f00", "#000"],
    });
    expect(merged.warnings[0]).toMatchObject({
      code: "ADJACENT_SAME_COLOR",
      path: "colors[1]",
    });
  });

  it("points at the exact invalid color", () => {
    const errors = expectErrors({
      mode: "colors",
      colors: ["#fff", "red", "#12345", 7],
    });
    expect(errors.map((e) => [e.path, e.code])).toEqual([
      ["colors[1]", "INVALID_COLOR"],
      ["colors[2]", "INVALID_COLOR"],
      ["colors[3]", "INVALID_COLOR"],
    ]);
  });
});

describe("roulette config — text mode (dynamic `+` slots)", () => {
  it("builds one segment per slot with palette colors", () => {
    const { value } = expectValid({
      mode: "text",
      title: "Donations",
      slots: ["donate $1", "donate $2"],
    });
    expect(value.title).toBe("Donations");
    expect(value.segments).toEqual([
      { id: "seg-0", label: "donate $1", color: WHEEL_PALETTE[0] },
      { id: "seg-1", label: "donate $2", color: WHEEL_PALETTE[1] },
    ]);
  });

  it.each([2, 3, 7, 8, 9, 17, 100, 250, 999, ROULETTE_LIMITS.MAX_SEGMENTS])(
    "scales to %i slots with no two neighbours sharing a color (wrap-around included)",
    (n) => {
      const { value } = expectValid({ mode: "text", slots: textSlots(n) });
      expect(value.segments).toHaveLength(n);
      expect(new Set(value.segments.map((s) => s.id)).size).toBe(n);
      for (let i = 0; i < n; i++) {
        expect(value.segments[i]!.color).not.toBe(
          value.segments[(i + 1) % n]!.color,
        );
      }
    },
  );

  it("has no product cap below the safety ceiling, and rejects above it in O(1)", () => {
    expectValid({
      mode: "text",
      slots: textSlots(ROULETTE_LIMITS.MAX_SEGMENTS),
    });
    const huge = new Array(5_000_000);
    const started = performance.now();
    const errors = expectErrors({ mode: "text", slots: huge });
    expect(performance.now() - started).toBeLessThan(50);
    expect(errors).toEqual([
      expect.objectContaining({ path: "slots", code: "TOO_MANY_SEGMENTS" }),
    ]);
  });

  it("needs at least two slots", () => {
    expect(expectErrors({ mode: "text", slots: ["solo"] })[0]!.code).toBe(
      "TOO_FEW_SEGMENTS",
    );
    expect(expectErrors({ mode: "text", slots: [] })[0]!.code).toBe(
      "TOO_FEW_SEGMENTS",
    );
  });

  it("flags empty and whitespace/invisible-only slots by index", () => {
    const errors = expectErrors({
      mode: "text",
      slots: ["ok", "   ", "", "\u200b\u200b", "\u202e"],
    });
    expect(errors.map((e) => e.path)).toEqual([
      "slots[1]",
      "slots[2]",
      "slots[3]",
      "slots[4]",
    ]);
    expect(new Set(errors.map((e) => e.code))).toEqual(
      new Set(["EMPTY_LABEL"]),
    );
  });

  it("strips control / bidi characters and collapses whitespace", () => {
    const { value } = expectValid({
      mode: "text",
      slots: ["  donate\u202e  $5 \n now ", "a\u0000b"],
    });
    expect(value.segments.map((s) => s.label)).toEqual(["donate $5 now", "ab"]);
  });

  it("keeps emoji sequences intact", () => {
    const { value } = expectValid({ mode: "text", slots: ["👨‍👩‍👧 family", "🎉"] });
    expect(value.segments[0]!.label).toBe("👨‍👩‍👧 family");
  });

  it("limits slot length in characters, not UTF-16 units", () => {
    const max = ROULETTE_LIMITS.MAX_LABEL_LENGTH;
    expectValid({ mode: "text", slots: ["😀".repeat(max), "b"] });
    const errors = expectErrors({
      mode: "text",
      slots: ["x".repeat(max + 1), "b"],
    });
    expect(errors[0]).toMatchObject({
      path: "slots[0]",
      code: "LABEL_TOO_LONG",
    });
  });

  it("accepts a custom color per slot and validates it", () => {
    const { value } = expectValid({
      mode: "text",
      slots: [{ text: "VIP", color: "#FFD700" }, "normal"],
    });
    expect(value.segments[0]).toMatchObject({ label: "VIP", color: "#ffd700" });
    const errors = expectErrors({
      mode: "text",
      slots: [{ text: "VIP", color: "gold" }, "x"],
    });
    expect(errors[0]!.path).toBe("slots[0].color");
  });

  it("caps the number of reported errors for huge broken forms", () => {
    const errors = expectErrors({
      mode: "text",
      slots: new Array(900).fill(""),
    });
    expect(errors).toHaveLength(ROULETTE_LIMITS.MAX_REPORTED_ERRORS);
  });
});

describe("roulette config — common fields and malformed input", () => {
  it.each([
    null,
    undefined,
    42,
    "text",
    [],
    { mode: "dice", slots: ["a", "b"] },
  ])("rejects %j", (input) => {
    expect(validateRouletteConfig(input).ok).toBe(false);
  });

  it("requires the list that matches the mode", () => {
    const errors = expectErrors({ mode: "colors", slots: ["a", "b"] });
    expect(errors[0]).toMatchObject({ path: "colors", code: "INVALID_TYPE" });
  });

  it("defaults and bounds the spin duration", () => {
    expect(
      expectValid({ mode: "text", slots: ["a", "b"] }).value.spinDurationMs,
    ).toBe(SPIN_TIMING.DEFAULT_DURATION_MS);
    expect(
      expectValid({ mode: "text", slots: ["a", "b"], spinDurationMs: 3000 })
        .value.spinDurationMs,
    ).toBe(3000);
    for (const bad of [100, 60_000, 2500.5, "6000"]) {
      const errors = expectErrors({
        mode: "text",
        slots: ["a", "b"],
        spinDurationMs: bad,
      });
      expect(errors[0]!.code).toBe("INVALID_DURATION");
    }
  });

  it("limits the title", () => {
    const errors = expectErrors({
      mode: "text",
      slots: ["a", "b"],
      title: "t".repeat(ROULETTE_LIMITS.MAX_TITLE_LENGTH + 1),
    });
    expect(errors[0]!.code).toBe("TITLE_TOO_LONG");
  });

  it("drops unknown fields (no prototype or extra data leaks into state)", () => {
    const { value } = expectValid(
      JSON.parse(
        '{"mode":"text","slots":["a","b"],"__proto__":{"admin":true},"extra":1}',
      ),
    );
    expect(Object.keys(value).sort()).toEqual([
      "mode",
      "segments",
      "spinDurationMs",
      "title",
    ]);
    expect((value as unknown as Record<string, unknown>).admin).toBeUndefined();
  });
});
