// ============================================================
// Live roulette sound design — synthesized with the Web Audio API.
//
// No audio files (nothing to download, nothing to license). Every
// sound is scheduled at an explicit time on any BaseAudioContext, so the
// same code plays live (AudioContext) and renders offline
// (OfflineAudioContext → WAV, for previews and tests).
//
//   tick      wooden peg "clack" each time the pointer passes a slot:
//             brighter while fast, louder and more distinct as the wheel
//             slows down (suspense)
//   whoosh    the launch: filtered-noise swoosh + low thump
//   suspense  the last stretch (the wheel crawls, few ticks): a heartbeat
//             drum that speeds up and swells, over a rising riser — cut
//             dead when the wheel stops
//   win       the reveal: impact boom, cymbal, arpeggio, held major
//             chord with vibrato, sparkles
//
// Browsers only start audio after a user gesture: call `unlock()` inside
// one (Join / Spin / the sound button), as SpeechPlayer.unlock() does for
// Robotina.
// ============================================================

export interface SoundGraph {
  ctx: BaseAudioContext;
  out: AudioNode;
  noise: AudioBuffer;
}

/** Master gain → soft compressor → speakers. One per context. */
export function createSoundGraph(
  ctx: BaseAudioContext,
  volume = 0.7,
): SoundGraph {
  const master = ctx.createGain();
  master.gain.value = volume;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  master.connect(comp).connect(ctx.destination);

  // 1 s of white noise, reused by every noisy sound (deterministic LCG so
  // offline renders are reproducible).
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noise.getChannelData(0);
  let seed = 0x2f6b4a1d;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = (seed / 0xffffffff) * 2 - 1;
  }
  return { ctx, out: master, noise };
}

function envelope(
  g: GainNode,
  when: number,
  peak: number,
  attack: number,
  decay: number,
): void {
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), when + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
}

function noiseBurst(
  graph: SoundGraph,
  when: number,
  duration: number,
  offset = 0,
): AudioBufferSourceNode {
  const src = graph.ctx.createBufferSource();
  src.buffer = graph.noise;
  src.start(when, offset % 0.9, duration);
  return src;
}

/** One peg click. `speed` 0..1 (1 = launch speed). */
export function scheduleTick(
  graph: SoundGraph,
  when: number,
  speed: number,
): void {
  const { ctx } = graph;
  const s = Math.min(1, Math.max(0, speed));
  // Slow = the dramatic part: louder, lower, longer.
  const loud = 0.55 + 0.45 * (1 - s);

  const click = noiseBurst(graph, when, 0.05, when * 7.3);
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 1800 + 2200 * s;
  band.Q.value = 5;
  const cg = ctx.createGain();
  envelope(cg, when, 0.55 * loud, 0.0015, 0.035 + 0.02 * (1 - s));
  click.connect(band).connect(cg).connect(graph.out);

  const peg = ctx.createOscillator();
  peg.type = "triangle";
  peg.frequency.setValueAtTime(700 + 600 * s, when);
  peg.frequency.exponentialRampToValueAtTime(260, when + 0.05);
  const pg = ctx.createGain();
  envelope(pg, when, 0.28 * loud, 0.002, 0.05 + 0.03 * (1 - s));
  peg.connect(pg).connect(graph.out);
  peg.start(when);
  peg.stop(when + 0.12);
}

/** The launch. */
export function scheduleWhoosh(graph: SoundGraph, when: number): void {
  const { ctx } = graph;
  const swoosh = noiseBurst(graph, when, 1.1, 0.2);
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.Q.value = 1.2;
  band.frequency.setValueAtTime(350, when);
  band.frequency.exponentialRampToValueAtTime(2800, when + 0.35);
  band.frequency.exponentialRampToValueAtTime(700, when + 1.0);
  const sg = ctx.createGain();
  sg.gain.setValueAtTime(0.0001, when);
  sg.gain.exponentialRampToValueAtTime(0.45, when + 0.18);
  sg.gain.exponentialRampToValueAtTime(0.0001, when + 1.05);
  swoosh.connect(band).connect(sg).connect(graph.out);

  const thump = ctx.createOscillator();
  thump.type = "sine";
  thump.frequency.setValueAtTime(140, when);
  thump.frequency.exponentialRampToValueAtTime(55, when + 0.3);
  const tg = ctx.createGain();
  envelope(tg, when, 0.6, 0.005, 0.32);
  thump.connect(tg).connect(graph.out);
  thump.start(when);
  thump.stop(when + 0.4);
}

function drum(graph: SoundGraph, when: number, level: number): void {
  const { ctx } = graph;
  const body = ctx.createOscillator();
  body.type = "sine";
  body.frequency.setValueAtTime(120, when);
  body.frequency.exponentialRampToValueAtTime(62, when + 0.16);
  const bg = ctx.createGain();
  envelope(bg, when, level, 0.004, 0.2);
  body.connect(bg).connect(graph.out);
  body.start(when);
  body.stop(when + 0.26);

  const skin = noiseBurst(graph, when, 0.05, when * 3.1);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 900;
  const sg = ctx.createGain();
  envelope(sg, when, level * 0.35, 0.002, 0.05);
  skin.connect(lp).connect(sg).connect(graph.out);
}

/**
 * The last stretch of a spin: heartbeat drum accelerating (0.42 s → 0.15 s
 * between beats) and swelling, over a noise riser; silent at `when +
 * duration` — the instant the wheel stops.
 */
export function scheduleSuspense(
  graph: SoundGraph,
  when: number,
  duration: number,
): void {
  const { ctx } = graph;
  const end = when + duration;
  let t = when;
  while (t < end - 0.08) {
    const progress = (t - when) / duration;
    drum(graph, t, 0.3 + 0.5 * progress);
    t += 0.42 - 0.27 * progress;
  }

  const riser = noiseBurst(graph, when, duration + 0.05, 0.3);
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.Q.value = 2;
  band.frequency.setValueAtTime(250, when);
  band.frequency.exponentialRampToValueAtTime(2400, end);
  const rg = ctx.createGain();
  rg.gain.setValueAtTime(0.0001, when);
  rg.gain.exponentialRampToValueAtTime(0.2, end - 0.03);
  rg.gain.linearRampToValueAtTime(0, end); // the cut
  riser.connect(band).connect(rg).connect(graph.out);
}

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;

/** The reveal fanfare (~2.5 s). */
export function scheduleWin(graph: SoundGraph, when: number): void {
  const { ctx } = graph;

  // Impact: a deep boom + a cymbal splash.
  const boom = ctx.createOscillator();
  boom.type = "sine";
  boom.frequency.setValueAtTime(160, when);
  boom.frequency.exponentialRampToValueAtTime(42, when + 0.45);
  const bg = ctx.createGain();
  envelope(bg, when, 0.9, 0.004, 0.6);
  boom.connect(bg).connect(graph.out);
  boom.start(when);
  boom.stop(when + 0.7);

  const cymbal = noiseBurst(graph, when, 1.8, 0.5);
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 5500;
  const cyg = ctx.createGain();
  envelope(cyg, when, 0.32, 0.003, 1.6);
  cymbal.connect(hp).connect(cyg).connect(graph.out);

  // Arpeggio up: C E G C.
  [C5, E5, G5, C6].forEach((freq, i) => {
    const t = when + 0.06 + i * 0.085;
    for (const [type, detune, level] of [
      ["triangle", 0, 0.22],
      ["square", 7, 0.05],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = detune;
      const g = ctx.createGain();
      envelope(g, t, level, 0.008, 0.45);
      o.connect(g).connect(graph.out);
      o.start(t);
      o.stop(t + 0.6);
    }
  });

  // Held major chord with vibrato ("ta-daaa").
  const chordAt = when + 0.42;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(900, chordAt);
  lp.frequency.linearRampToValueAtTime(2600, chordAt + 0.25);
  const cg = ctx.createGain();
  cg.gain.setValueAtTime(0.0001, chordAt);
  cg.gain.exponentialRampToValueAtTime(0.16, chordAt + 0.06);
  cg.gain.setValueAtTime(0.16, chordAt + 1.2);
  cg.gain.exponentialRampToValueAtTime(0.0001, chordAt + 2.1);
  lp.connect(cg).connect(graph.out);
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 5.5;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 6; // cents
  lfo.connect(lfoGain);
  lfo.start(chordAt);
  lfo.stop(chordAt + 2.2);
  for (const freq of [C5, E5, G5, C6]) {
    for (const detune of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = freq;
      o.detune.value = detune;
      lfoGain.connect(o.detune);
      o.connect(lp);
      o.start(chordAt);
      o.stop(chordAt + 2.2);
    }
  }

  // Sparkles on top.
  [2093, 2637, 3136, 2637, 4186].forEach((freq, i) => {
    const t = when + 0.55 + i * 0.11;
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = freq;
    const g = ctx.createGain();
    envelope(g, t, 0.07, 0.004, 0.25);
    o.connect(g).connect(graph.out);
    o.start(t);
    o.stop(t + 0.3);
  });
}

// ─── Live player ───────────────────────────────────────────────

export interface RouletteSounds {
  /** Call inside a user gesture (click / key / touch). */
  unlock(): Promise<boolean>;
  isUnlocked(): boolean;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  /** Pointer passed a slot. Throttled (≤ 1 per `minTickIntervalMs`). */
  tick(speed: number): void;
  spinStart(): void;
  /** Last stretch of the spin, ending with the wheel (seconds). */
  suspense(durationSec: number): void;
  win(): void;
  dispose(): void;
}

export function createRouletteSounds(
  options: {
    createContext?: () => AudioContext;
    now?: () => number;
    minTickIntervalMs?: number;
  } = {},
): RouletteSounds {
  const now = options.now ?? (() => performance.now());
  const minTick = options.minTickIntervalMs ?? 45;
  const makeContext =
    options.createContext ??
    (() => {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      return new Ctor!();
    });
  let graph: SoundGraph | null = null;
  let muted = false;
  let lastTick = -Infinity;

  const ready = (): SoundGraph | null =>
    !muted && graph && graph.ctx.state === "running" ? graph : null;

  return {
    async unlock() {
      try {
        if (!graph) graph = createSoundGraph(makeContext());
        const ctx = graph.ctx as AudioContext;
        if (ctx.state !== "running") await ctx.resume();
        return ctx.state === "running";
      } catch {
        return false; // no Web Audio: the game works silently
      }
    },
    isUnlocked: () => graph?.ctx.state === "running",
    setMuted(value) {
      muted = value;
    },
    isMuted: () => muted,
    tick(speed) {
      const g = ready();
      if (!g) return;
      const t = now();
      if (t - lastTick < minTick) return;
      lastTick = t;
      scheduleTick(g, g.ctx.currentTime + 0.005, speed);
    },
    spinStart() {
      const g = ready();
      if (g) scheduleWhoosh(g, g.ctx.currentTime + 0.01);
    },
    suspense(durationSec) {
      const g = ready();
      if (g && durationSec > 0.3)
        scheduleSuspense(g, g.ctx.currentTime + 0.01, durationSec);
    },
    win() {
      const g = ready();
      if (g) scheduleWin(g, g.ctx.currentTime + 0.02);
    },
    dispose() {
      const ctx = graph?.ctx as AudioContext | undefined;
      graph = null;
      void ctx?.close?.().catch(() => undefined);
    },
  };
}
