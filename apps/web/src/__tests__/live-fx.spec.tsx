/**
 * Live roulette sound and effects (ARCHITECTURE.md §14j): the synthesized
 * sounds, when they play on the spin timeline, when the result reveal
 * fires, and the wheel's ticks/celebration.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook } from "@testing-library/react";
import {
  validateRouletteConfig,
  type ClientRoomState,
  type SpinPlan,
  type SpinResult,
} from "@creator-hub/live-engine/client";
import {
  createRouletteSounds,
  createSoundGraph,
  scheduleSuspense,
  scheduleTick,
  scheduleWhoosh,
  scheduleWin,
} from "@/lib/live/roulette-sounds";
import { SUSPENSE_FROM } from "@/lib/live/timeline";
import { useSpinStartSound } from "@/hooks/use-roulette-sounds";
import { useResultReveal } from "@/hooks/use-result-reveal";
import {
  REVEAL_DURATION_MS,
  ResultReveal,
} from "@/components/live/result-reveal";
import { RouletteWheel } from "@/components/live/roulette-wheel";

// jsdom has no canvas: the confetti is a visual-only layer.
vi.mock("@/components/live/confetti", () => ({ Confetti: () => null }));

// ─── A recording stand-in for the Web Audio API ────────────────────────

interface Played {
  kind: "osc" | "noise";
  type?: string;
  freq?: number;
  start: number;
  stop?: number;
}

function fakeAudioContext(state: "running" | "suspended" = "running") {
  const played: Played[] = [];
  const param = () => {
    const p = {
      value: 0,
      first: undefined as number | undefined,
      setValueAtTime(v: number) {
        if (p.first === undefined) p.first = v;
        return p;
      },
      exponentialRampToValueAtTime: () => p,
      linearRampToValueAtTime: () => p,
    };
    return p;
  };
  const node = <T extends object>(extra: T) => ({
    connect: (n: unknown) => n,
    ...extra,
  });
  const ctx = {
    state,
    currentTime: 10,
    sampleRate: 8000,
    destination: {},
    createGain: () => node({ gain: param() }),
    createBiquadFilter: () =>
      node({ type: "", frequency: param(), Q: param() }),
    createDynamicsCompressor: () =>
      node({
        threshold: param(),
        ratio: param(),
        attack: param(),
        release: param(),
      }),
    createBuffer: (_c: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    }),
    createOscillator: () => {
      const entry: Played = { kind: "osc", start: NaN };
      const o = node({
        type: "sine",
        frequency: param(),
        detune: param(),
        start(t: number) {
          entry.type = o.type;
          entry.freq = o.frequency.first ?? o.frequency.value;
          entry.start = t;
          played.push(entry);
        },
        stop(t: number) {
          entry.stop = t;
        },
      });
      return o;
    },
    createBufferSource: () =>
      node({
        buffer: null,
        start(t: number, _offset: number, duration: number) {
          played.push({ kind: "noise", start: t, stop: t + duration });
        },
      }),
    resume: vi.fn(async () => {
      ctx.state = "running";
    }),
    close: vi.fn(async () => undefined),
  };
  return { ctx, played };
}

const graphOf = () => {
  const fake = fakeAudioContext();
  const graph = createSoundGraph(fake.ctx as unknown as BaseAudioContext);
  return { graph, played: fake.played };
};

describe("sound design (scheduled synthesis)", () => {
  it("a tick is a short click + peg, brighter when fast", () => {
    const { graph, played } = graphOf();
    scheduleTick(graph, 1, 1);
    scheduleTick(graph, 2, 0);
    const pegs = played.filter((p) => p.kind === "osc");
    expect(pegs).toHaveLength(2);
    expect(pegs[0]!.freq).toBeGreaterThan(pegs[1]!.freq!);
    expect(played.every((p) => (p.stop ?? p.start) - p.start <= 0.15)).toBe(
      true,
    );
  });

  it("the launch is a noise whoosh over a low thump", () => {
    const { graph, played } = graphOf();
    scheduleWhoosh(graph, 0);
    expect(played.some((p) => p.kind === "noise")).toBe(true);
    expect(played.find((p) => p.kind === "osc")).toMatchObject({
      type: "sine",
      freq: 140,
    });
  });

  it("suspense beats speed up and everything stops when the wheel does", () => {
    const { graph, played } = graphOf();
    scheduleSuspense(graph, 5, 1.7);
    const beats = played.filter((p) => p.kind === "osc").map((p) => p.start);
    expect(beats.length).toBeGreaterThanOrEqual(5);
    const gaps = beats.slice(1).map((t, i) => t - beats[i]!);
    for (let i = 1; i < gaps.length; i++)
      expect(gaps[i]!).toBeLessThan(gaps[i - 1]!);
    expect(Math.max(...beats)).toBeLessThan(5 + 1.7);
  });

  it("the win is a boom, the C-E-G-C arpeggio and a held chord", () => {
    const { graph, played } = graphOf();
    scheduleWin(graph, 0);
    const freqs = played
      .filter((p) => p.kind === "osc")
      .map((p) => Math.round(p.freq!));
    expect(freqs).toContain(160); // boom
    for (const note of [523, 659, 784, 1047]) expect(freqs).toContain(note);
    expect(played.filter((p) => p.type === "sawtooth")).toHaveLength(8); // 4 notes × 2 voices
  });
});

describe("live player", () => {
  it("stays silent until unlocked by a gesture, then plays", async () => {
    const fake = fakeAudioContext("suspended");
    const sounds = createRouletteSounds({
      createContext: () => fake.ctx as never,
    });
    sounds.tick(1);
    expect(fake.played).toHaveLength(0);
    expect(await sounds.unlock()).toBe(true);
    expect(fake.ctx.resume).toHaveBeenCalled();
    sounds.spinStart();
    expect(fake.played.length).toBeGreaterThan(0);
  });

  it("mute silences everything", async () => {
    const fake = fakeAudioContext();
    const sounds = createRouletteSounds({
      createContext: () => fake.ctx as never,
    });
    await sounds.unlock();
    sounds.setMuted(true);
    sounds.tick(1);
    sounds.spinStart();
    sounds.suspense(2);
    sounds.win();
    expect(fake.played).toHaveLength(0);
  });

  it("throttles ticks (a 1,000-slot wheel doesn't machine-gun)", async () => {
    let t = 0;
    const fake = fakeAudioContext();
    const sounds = createRouletteSounds({
      createContext: () => fake.ctx as never,
      now: () => t,
      minTickIntervalMs: 45,
    });
    await sounds.unlock();
    for (let i = 0; i < 100; i++) {
      sounds.tick(1);
      t += 5; // 100 slots passed in 500 ms
    }
    const pegs = fake.played.filter((p) => p.kind === "osc");
    expect(pegs.length).toBeLessThanOrEqual(12);
    expect(pegs.length).toBeGreaterThanOrEqual(10);
  });

  it("works silently without Web Audio", async () => {
    const sounds = createRouletteSounds({
      createContext: () => {
        throw new Error("no audio");
      },
    });
    expect(await sounds.unlock()).toBe(false);
    expect(() => sounds.win()).not.toThrow();
  });
});

// ─── Timeline hooks ────────────────────────────────────────────────────

const PLAN: SpinPlan = {
  spinId: "s1",
  configVersion: 1,
  segmentCount: 10,
  winningIndex: 3,
  fromRotation: 0,
  toRotation: 2000,
  startsAt: 1_000,
  durationMs: 6_000,
  easing: "ease-out-quart",
};

function mockSounds() {
  return {
    unlock: vi.fn(async () => true),
    isUnlocked: () => true,
    setMuted: vi.fn(),
    isMuted: () => false,
    tick: vi.fn(),
    spinStart: vi.fn(),
    suspense: vi.fn(),
    win: vi.fn(),
    dispose: vi.fn(),
  };
}

describe("spin sounds on the timeline", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("whoosh when the wheel starts, suspense for the last stretch, ending with the wheel", () => {
    let now = 500;
    const sounds = mockSounds();
    renderHook(() => useSpinStartSound(sounds, PLAN, () => now));
    act(() => {
      vi.advanceTimersByTime(499);
    });
    expect(sounds.spinStart).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(sounds.spinStart).toHaveBeenCalledTimes(1);

    const suspenseAt = PLAN.startsAt + PLAN.durationMs * SUSPENSE_FROM;
    now = suspenseAt;
    act(() => {
      vi.advanceTimersByTime(suspenseAt - 1_000);
    });
    expect(sounds.suspense).toHaveBeenCalledTimes(1);
    const seconds = sounds.suspense.mock.calls[0]![0] as number;
    expect(seconds * 1000).toBeCloseTo(
      PLAN.startsAt + PLAN.durationMs - suspenseAt,
      0,
    );
  });

  it("a late joiner doesn't hear a launch that already happened", () => {
    const sounds = mockSounds();
    renderHook(() =>
      useSpinStartSound(sounds, PLAN, () => PLAN.startsAt + 3_000),
    );
    act(() => {
      vi.runAllTimers();
    });
    expect(sounds.spinStart).not.toHaveBeenCalled();
    expect(sounds.suspense).toHaveBeenCalledTimes(1); // still ahead
  });
});

function roomState(over: Partial<ClientRoomState>): ClientRoomState {
  return {
    roomId: "r",
    seq: 1,
    phase: "IDLE",
    host: { displayName: "Ibai", avatarUrl: null, online: true },
    configVersion: 1,
    config: null,
    rotation: 0,
    spin: null,
    lastResult: null,
    spinCount: 0,
    viewers: 1,
    presenceAt: 0,
    closedReason: null,
    expiresAt: 0,
    you: { role: "viewer", viewerId: "v", name: "Ana", viewerToken: null },
    shareUrl: null,
    ...over,
  };
}

const RESULT: SpinResult = {
  spinId: "s1",
  winningIndex: 3,
  segment: { id: "seg-3", label: "Donate $5", color: "#22c55e" },
  rotation: 20,
  settledAt: 7_000,
};

describe("result reveal trigger", () => {
  it("celebrates a spin this screen watched", () => {
    const { result, rerender } = renderHook(({ s }) => useResultReveal(s), {
      initialProps: { s: roomState({ phase: "SPINNING", spin: PLAN }) },
    });
    expect(result.current.reveal).toBeNull();
    rerender({
      s: roomState({ phase: "RESULT", lastResult: RESULT, spinCount: 1 }),
    });
    expect(result.current.reveal).toEqual(RESULT);
    act(() => result.current.dismiss());
    expect(result.current.reveal).toBeNull();
  });

  it("doesn't replay the past for someone who joins after the result", () => {
    const { result } = renderHook(() =>
      useResultReveal(
        roomState({ phase: "RESULT", lastResult: RESULT, spinCount: 1 }),
      ),
    );
    expect(result.current.reveal).toBeNull();
  });

  it("a new round or a new spin clears it", () => {
    const { result, rerender } = renderHook(({ s }) => useResultReveal(s), {
      initialProps: { s: roomState({ phase: "SPINNING", spin: PLAN }) },
    });
    rerender({ s: roomState({ phase: "RESULT", lastResult: RESULT }) });
    rerender({ s: roomState({ phase: "IDLE" }) });
    expect(result.current.reveal).toBeNull();
  });
});

describe("ResultReveal", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("shows the winner, then steps aside on its own", () => {
    const onDone = vi.fn();
    const { getByText } = render(
      <ResultReveal
        result={RESULT}
        mode="text"
        spinNumber={4}
        onDone={onDone}
      />,
    );
    expect(getByText("Donate $5")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(REVEAL_DURATION_MS - 1);
    });
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("tap or Esc skips it", () => {
    const onDone = vi.fn();
    const { getByTestId } = render(
      <ResultReveal
        result={RESULT}
        mode="text"
        spinNumber={1}
        onDone={onDone}
      />,
    );
    fireEvent.click(getByTestId("result-reveal"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onDone).toHaveBeenCalledTimes(2);
  });
});

// ─── Wheel: ticks and celebration ──────────────────────────────────────

describe("RouletteWheel effects", () => {
  const config = (() => {
    const r = validateRouletteConfig({
      mode: "text",
      slots: Array.from({ length: 10 }, (_, i) => `s${i}`),
    });
    if (!r.ok) throw new Error();
    return r.value;
  })();

  beforeEach(() =>
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "performance",
      ],
    }),
  );
  afterEach(() => vi.useRealTimers());

  it("ticks as the pointer passes slots, slower and slower, then stops", () => {
    let now = PLAN.startsAt;
    const speeds: number[] = [];
    render(
      <RouletteWheel
        config={config}
        spin={PLAN}
        serverNow={() => now}
        onTick={(v) => speeds.push(v)}
      />,
    );
    for (let i = 0; i < 400; i++) {
      now += 16;
      act(() => {
        vi.advanceTimersByTime(16);
      });
    }
    expect(speeds.length).toBeGreaterThan(20);
    for (let i = 1; i < speeds.length; i++)
      expect(speeds[i]!).toBeLessThanOrEqual(speeds[i - 1]!);
    const count = speeds.length;
    for (let i = 0; i < 50; i++) {
      now += 16;
      act(() => {
        vi.advanceTimersByTime(16);
      });
    }
    expect(speeds.length).toBe(count); // stopped
  });

  it("publishes the speed for the CSS effects and flags the last stretch", () => {
    let now = PLAN.startsAt + 100;
    const { container } = render(
      <RouletteWheel config={config} spin={PLAN} serverNow={() => now} />,
    );
    const box = container.querySelector(".live-wheel") as HTMLElement;
    expect(Number(box.style.getPropertyValue("--spin-speed"))).toBeGreaterThan(
      0.8,
    );
    expect(box.hasAttribute("data-fast")).toBe(true);
    now = PLAN.startsAt + PLAN.durationMs * (SUSPENSE_FROM + 0.05);
    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(box.hasAttribute("data-suspense")).toBe(true);
    expect(box.hasAttribute("data-fast")).toBe(false);
  });

  it("celebrates the winner only once it has stopped", () => {
    const { container, rerender } = render(
      <RouletteWheel
        config={config}
        spin={PLAN}
        highlightIndex={3}
        celebrate
      />,
    );
    expect(container.querySelector("[data-celebrate]")).toBeNull();
    rerender(<RouletteWheel config={config} highlightIndex={3} celebrate />);
    const box = container.querySelector("[data-celebrate]") as HTMLElement;
    expect(box).not.toBeNull();
    expect(box.style.getPropertyValue("--win-color")).toBe(
      config.segments[3]!.color,
    );
    expect(container.querySelector(".live-shockwave")).not.toBeNull();
    expect(container.querySelector(".live-win-pulse")).not.toBeNull();
  });
});
