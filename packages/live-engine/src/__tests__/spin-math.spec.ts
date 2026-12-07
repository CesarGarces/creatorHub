import { describe, expect, it } from "vitest";
import { SPIN_TIMING } from "../shared/constants";
import { createSeededRandom } from "../shared/random";
import {
  drawSpinPlan,
  easeOutQuart,
  landingRotation,
  normalizeDegrees,
  rotationAt,
  segmentIndexAtRotation,
  spinEndsAt,
  spinProgress,
  spinSpeed,
  type SpinPlan,
} from "../shared/spin-math";
import { cryptoRandom } from "../security/ids";

const START = 1_700_000_000_000;

function plan(seed: number, segmentCount: number, fromRotation = 0): SpinPlan {
  return drawSpinPlan(createSeededRandom(seed), {
    spinId: `s${seed}`,
    configVersion: 1,
    segmentCount,
    fromRotation,
    startsAt: START,
    durationMs: 6000,
  });
}

describe("spin geometry", () => {
  it("maps rotations to the segment under the 12 o'clock pointer", () => {
    // 4 segments of 90°. Rotation 0: wheel angle 0 (start of segment 0).
    expect(segmentIndexAtRotation(0, 4)).toBe(0);
    // Rotating clockwise by 10° brings the END of segment 3 under the pointer.
    expect(segmentIndexAtRotation(10, 4)).toBe(3);
    expect(segmentIndexAtRotation(-10, 4)).toBe(0);
    expect(segmentIndexAtRotation(360 * 5 + 100, 4)).toBe(2);
  });

  it.each([2, 3, 6, 37, 100, 1000])(
    "every plan lands inside its winning segment (n = %i)",
    (n) => {
      for (let seed = 1; seed <= 500; seed++) {
        const p = plan(seed, n, (seed * 37.3) % 360);
        expect(segmentIndexAtRotation(p.toRotation, n)).toBe(p.winningIndex);
      }
    },
  );

  it("lands away from segment borders (unambiguous pointer)", () => {
    const n = 1000;
    const s = 360 / n;
    for (let seed = 1; seed <= 500; seed++) {
      const p = plan(seed, n);
      const wheelAngle = normalizeDegrees(-p.toRotation);
      const into = (wheelAngle - p.winningIndex * s) / s;
      expect(into).toBeGreaterThanOrEqual(
        SPIN_TIMING.MIN_LANDING_FRACTION - 1e-6,
      );
      expect(into).toBeLessThanOrEqual(SPIN_TIMING.MAX_LANDING_FRACTION + 1e-6);
    }
  });

  it("always spins clockwise for the configured number of full turns", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const p = plan(seed, 12, 123.4);
      const turns = (p.toRotation - p.fromRotation) / 360;
      expect(turns).toBeGreaterThanOrEqual(SPIN_TIMING.MIN_TURNS);
      expect(turns).toBeLessThan(SPIN_TIMING.MAX_TURNS + 1);
    }
  });

  it("landingRotation is exact for a hand-computed case", () => {
    // 4 × 90°, land in the middle of segment 1 (wheel angle 135°): rest at 225°.
    const to = landingRotation({
      fromRotation: 0,
      segmentCount: 4,
      winningIndex: 1,
      landingFraction: 0.5,
      turns: 5,
    });
    expect(to).toBe(5 * 360 + 225);
  });
});

describe("spin timing — drift-free rendering", () => {
  it("easing is monotonic from 0 to 1", () => {
    let previous = -1;
    for (let i = 0; i <= 1000; i++) {
      const v = easeOutQuart(i / 1000);
      expect(v).toBeGreaterThanOrEqual(previous);
      previous = v;
    }
    expect(easeOutQuart(0)).toBe(0);
    expect(easeOutQuart(1)).toBe(1);
  });

  it("rotationAt is a pure function of (plan, serverTime): every screen draws the same frame", () => {
    const p = plan(3, 24, 45);
    const wire: SpinPlan = JSON.parse(JSON.stringify(p)); // what clients receive
    for (let t = START - 1000; t <= spinEndsAt(p) + 1000; t += 97) {
      expect(rotationAt(wire, t)).toBe(rotationAt(p, t));
    }
  });

  it("holds at fromRotation before startsAt and exactly at toRotation after the end", () => {
    const p = plan(5, 10, 90);
    expect(rotationAt(p, START - 400)).toBe(p.fromRotation);
    expect(rotationAt(p, spinEndsAt(p))).toBe(p.toRotation);
    expect(rotationAt(p, spinEndsAt(p) + 60_000)).toBe(p.toRotation);
    expect(spinProgress(p, START + 3000)).toBe(0.5);
  });

  it("a late joiner (mid-spin) computes the same angle as someone watching from the start", () => {
    const p = plan(8, 50);
    const t = START + 4321;
    const watcherFrames = [START, START + 1000, START + 2000, t].map((x) =>
      rotationAt(p, x),
    );
    expect(rotationAt(p, t)).toBe(watcherFrames.at(-1));
  });

  it("the rotation only ever moves forward", () => {
    const p = plan(11, 7);
    let previous = -Infinity;
    for (let t = START; t <= spinEndsAt(p); t += 16) {
      const r = rotationAt(p, t);
      expect(r).toBeGreaterThanOrEqual(previous);
      previous = r;
    }
  });
});

describe("spin fairness", () => {
  it("the CSPRNG gives every segment the same odds (χ² sanity check)", () => {
    const n = 8;
    const draws = 40_000;
    const counts = new Array(n).fill(0);
    for (let i = 0; i < draws; i++) counts[cryptoRandom.int(n)]++;
    const expected = draws / n;
    const chi2 = counts.reduce(
      (acc, c) => acc + (c - expected) ** 2 / expected,
      0,
    );
    // df = 7 — p = 0.001 critical value is 24.32.
    expect(chi2).toBeLessThan(24.32);
  });

  it("cryptoRandom.float stays in [0, 1)", () => {
    for (let i = 0; i < 10_000; i++) {
      const f = cryptoRandom.float();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
    }
  });
});

describe("normalizeDegrees", () => {
  it("returns [0, 360) and never -0", () => {
    expect(Object.is(normalizeDegrees(-0), 0)).toBe(true);
    expect(Object.is(normalizeDegrees(-360), 0)).toBe(true);
    expect(normalizeDegrees(-90)).toBe(270);
    expect(normalizeDegrees(725)).toBe(5);
  });
});

describe("spinSpeed (drives sound and effects)", () => {
  it("is 0 before the start and after the end, 1 at launch, and only decreases", () => {
    const p = plan(21, 12);
    expect(spinSpeed(p, START - 100)).toBe(0);
    expect(spinSpeed(p, START)).toBe(1);
    expect(spinSpeed(p, spinEndsAt(p))).toBe(0);
    let previous = 1;
    for (let t = START; t <= spinEndsAt(p); t += 50) {
      const v = spinSpeed(p, t);
      expect(v).toBeLessThanOrEqual(previous);
      previous = v;
    }
  });

  it("matches the slope of the rendered rotation", () => {
    const p = plan(22, 12);
    const t = START + 1500;
    const dt = 1;
    const slope = (rotationAt(p, t + dt) - rotationAt(p, t - dt)) / (2 * dt);
    const launch = (4 * (p.toRotation - p.fromRotation)) / p.durationMs;
    expect(slope / launch).toBeCloseTo(spinSpeed(p, t), 3);
  });
});
