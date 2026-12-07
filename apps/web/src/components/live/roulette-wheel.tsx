"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@creator-hub/ui";
import {
  computeWheelLayout,
  rotationAt,
  segmentIndexAtRotation,
  segmentPath,
  spinEndsAt,
  spinProgress,
  spinSpeed,
  type RouletteConfig,
  type SpinPlan,
} from "@creator-hub/live-engine/client";
import { SUSPENSE_FROM } from "@/lib/live/timeline";

/** ViewBox geometry (the SVG scales to its container). */
const C = 500;
const R = 450; // segments
const RIM = 490;
const BULBS = 24;

export interface RouletteWheelProps {
  config: Pick<RouletteConfig, "mode" | "segments">;
  /** Rest angle (deg) when not spinning. */
  rotation?: number;
  /** Running spin: the wheel renders rotationAt(spin, serverNow()). */
  spin?: SpinPlan | null;
  /** Server clock (clock sync). Defaults to the local clock. */
  serverNow?: () => number;
  /** Winning segment to highlight (others dim). */
  highlightIndex?: number | null;
  /** Slow decorative rotation (lobby / invite screen). */
  idle?: boolean;
  /**
   * Called each time the pointer passes a slot during a spin, with the
   * wheel's speed (0..1) — the sound's tick.
   */
  onTick?: (speed: number) => void;
  /** The wheel just stopped on the winner: impact, shockwave, lights. */
  celebrate?: boolean;
  className?: string;
  ariaLabel?: string;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

/**
 * The live roulette. Every screen (host panel, OBS overlay, viewers)
 * renders the same wheel from the same config, and during a spin the same
 * angle for the same server time — the animation is a pure function of the
 * spin plan (ARCHITECTURE.md §14j), written straight to the DOM each frame
 * (no React render per frame).
 */
export function RouletteWheel({
  config,
  rotation = 0,
  spin = null,
  serverNow,
  highlightIndex = null,
  idle = false,
  onTick,
  celebrate = false,
  className,
  ariaLabel,
}: RouletteWheelProps) {
  const uid = useId().replace(/:/g, "");
  const containerRef = useRef<HTMLDivElement>(null);
  const rotorRef = useRef<SVGGElement>(null);
  const pointerRef = useRef<SVGGElement>(null);
  const [diameterPx, setDiameterPx] = useState(600);
  const reducedMotion = usePrefersReducedMotion();
  const clockRef = useRef(serverNow ?? (() => Date.now()));
  clockRef.current = serverNow ?? (() => Date.now());
  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;

  // Label policy depends on the real rendered size (phone vs OBS 1080p).
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry?.contentRect.width ?? 0;
      if (w > 0) setDiameterPx(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const segmentDiameterPx = (diameterPx * (2 * R)) / 1000;
  const layout = useMemo(
    () =>
      computeWheelLayout(config, {
        diameter: Math.max(120, segmentDiameterPx),
      }),
    [config, segmentDiameterPx],
  );
  const k = (2 * R) / layout.diameter; // layout px → viewBox units
  const n = layout.segmentCount;
  const spinning = spin !== null;

  useEffect(() => {
    const rotor = rotorRef.current;
    if (!rotor) return;
    const set = (deg: number) =>
      rotor.setAttribute("transform", `rotate(${deg.toFixed(3)} ${C} ${C})`);

    const box = containerRef.current;
    const setFx = (speed: number, suspense: boolean) => {
      if (!box) return;
      box.style.setProperty("--spin-speed", speed.toFixed(3));
      const fast = speed > 0.35;
      if (fast !== box.hasAttribute("data-fast"))
        box.toggleAttribute("data-fast", fast);
      if (suspense !== box.hasAttribute("data-suspense")) {
        box.toggleAttribute("data-suspense", suspense);
      }
    };

    let raf = 0;
    let lastIndex = -1;
    const tick = (deg: number, speed: number) => {
      const index = segmentIndexAtRotation(deg, n);
      if (lastIndex !== -1 && index !== lastIndex) {
        onTickRef.current?.(speed);
        const p = pointerRef.current;
        if (p && n <= 60) {
          p.classList.remove("live-pointer-tick");
          void p.getBoundingClientRect(); // restart the CSS animation
          p.classList.add("live-pointer-tick");
        }
      }
      lastIndex = index;
    };

    if (spin) {
      const end = spinEndsAt(spin);
      // Low-end device guard: sustained slow frames → "lite" effects
      // (no blur, no rays) for the rest of this page's life.
      let lastFrameAt = performance.now();
      let slowFrames = 0;
      const frame = () => {
        const t = performance.now();
        slowFrames = t - lastFrameAt > 34 ? slowFrames + 1 : 0;
        lastFrameAt = t;
        if (slowFrames >= 12) box?.setAttribute("data-lite", "");
        const now = clockRef.current();
        const deg = reducedMotion
          ? now >= end
            ? spin.toRotation
            : spin.fromRotation
          : rotationAt(spin, now);
        set(deg);
        const speed = spinSpeed(spin, now);
        tick(deg, speed);
        if (!reducedMotion) {
          setFx(speed, now < end && spinProgress(spin, now) >= SUSPENSE_FROM);
        }
        if (now < end + 100) raf = requestAnimationFrame(frame);
        else setFx(0, false);
      };
      frame();
    } else if (idle && !reducedMotion) {
      setFx(0, false);
      const start = performance.now();
      const frame = (t: number) => {
        set(rotation + (t - start) * 0.006);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    } else {
      setFx(0, false);
      set(rotation);
    }
    return () => cancelAnimationFrame(raf);
  }, [spin, rotation, idle, reducedMotion, n]);

  const showHighlight = highlightIndex !== null && !spinning;
  const showCelebration = celebrate && showHighlight;
  const winColor =
    highlightIndex !== null
      ? (layout.segments[highlightIndex]?.color ?? "#00bbd9")
      : "#00bbd9";

  return (
    <div
      ref={containerRef}
      data-celebrate={showCelebration ? "" : undefined}
      className={cn(
        "live-wheel relative aspect-square w-full select-none",
        className,
      )}
      style={{ "--win-color": winColor } as React.CSSProperties}
    >
      {/* Light rays behind the wheel: fade in with the speed, burst on the win */}
      <div
        aria-hidden
        className="live-rays pointer-events-none absolute -inset-[22%] rounded-full"
      />
      {showCelebration && (
        <div
          aria-hidden
          className="live-shockwave pointer-events-none absolute inset-[2%]"
        />
      )}
      <svg
        viewBox="0 0 1000 1000"
        role="img"
        aria-label={ariaLabel}
        className="live-wheel-svg relative h-full w-full overflow-visible"
      >
        <defs>
          <radialGradient id={`rim-${uid}`} cx="50%" cy="40%" r="60%">
            <stop offset="0%" stopColor="#243049" />
            <stop offset="100%" stopColor="#0b0f19" />
          </radialGradient>
          <radialGradient id={`shine-${uid}`} cx="35%" cy="25%" r="75%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
            <stop offset="45%" stopColor="#ffffff" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.18" />
          </radialGradient>
          <radialGradient id={`hub-${uid}`} cx="50%" cy="35%" r="70%">
            <stop offset="0%" stopColor="#1a2236" />
            <stop offset="100%" stopColor="#0b0f19" />
          </radialGradient>
          <filter
            id={`glow-${uid}`}
            x="-50%"
            y="-50%"
            width="200%"
            height="200%"
          >
            <feDropShadow
              dx="0"
              dy="6"
              stdDeviation="10"
              floodColor="#00bbd9"
              floodOpacity="0.65"
            />
          </filter>
          <filter
            id={`halo-${uid}`}
            x="-20%"
            y="-20%"
            width="140%"
            height="140%"
          >
            <feGaussianBlur stdDeviation="18" />
          </filter>
        </defs>

        {/* Halo + rim */}
        <circle
          cx={C}
          cy={C}
          r={RIM}
          fill="none"
          stroke="#00bbd9"
          strokeWidth="26"
          filter={`url(#halo-${uid})`}
          className="live-halo"
        />
        <circle
          cx={C}
          cy={C}
          r={RIM}
          fill={`url(#rim-${uid})`}
          stroke="#2a3650"
          strokeWidth="4"
        />
        {Array.from({ length: BULBS }, (_, i) => {
          const a = (i / BULBS) * 2 * Math.PI;
          return (
            <circle
              key={i}
              cx={C + 470 * Math.sin(a)}
              cy={C - 470 * Math.cos(a)}
              r="7"
              fill={i % 2 === 0 ? "#f1f5f9" : "#00bbd9"}
              className={cn(
                spinning && "animate-live-bulb",
                showCelebration && "animate-live-bulb-win",
              )}
              style={{ animationDelay: `${(i % 2) * 0.25}s` }}
            />
          );
        })}

        {/* Rotating part */}
        <g ref={rotorRef} className={cn(n <= 120 && "live-rotor-blur")}>
          {layout.segments.map((s) => (
            <path
              key={s.id}
              data-segment={s.index}
              d={segmentPath(C, C, R, s.startAngle, s.endAngle)}
              fill={s.color}
              stroke={layout.separators ? "#0b0f19" : "none"}
              strokeWidth={layout.separators ? 3 : 0}
              opacity={showHighlight && s.index !== highlightIndex ? 0.3 : 1}
              className="transition-opacity duration-500"
            />
          ))}
          {layout.labels.visible &&
            layout.segments.map((s) =>
              s.displayLabel ? (
                <text
                  key={`l-${s.id}`}
                  transform={`rotate(${s.centerAngle - 90} ${C} ${C})`}
                  x={C + layout.labels.outerRadius * k}
                  y={C}
                  textAnchor="end"
                  dominantBaseline="central"
                  fontSize={layout.labels.fontSize * k}
                  fontWeight={700}
                  fill={s.textColor}
                  opacity={
                    showHighlight && s.index !== highlightIndex ? 0.35 : 1
                  }
                  className="font-sans transition-opacity duration-500"
                >
                  {s.displayLabel}
                </text>
              ) : null,
            )}
          {showHighlight && layout.segments[highlightIndex] && (
            <path
              data-highlight={highlightIndex}
              d={segmentPath(
                C,
                C,
                R,
                layout.segments[highlightIndex].startAngle,
                layout.segments[highlightIndex].endAngle,
              )}
              fill="none"
              stroke="#f1f5f9"
              strokeWidth="8"
              strokeLinejoin="round"
              className={cn(
                "animate-fade-in",
                showCelebration && "live-win-pulse",
              )}
            />
          )}
        </g>

        {/* Glass shine + inner ring (static) */}
        <circle
          cx={C}
          cy={C}
          r={R}
          fill={`url(#shine-${uid})`}
          pointerEvents="none"
        />
        <circle
          cx={C}
          cy={C}
          r={R}
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.08"
          strokeWidth="3"
        />

        {/* Hub with the Creator Hub mark */}
        <circle
          cx={C}
          cy={C}
          r="98"
          fill={`url(#hub-${uid})`}
          stroke="#00bbd9"
          strokeWidth="5"
        />
        <circle
          cx={C}
          cy={C}
          r="84"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.08"
          strokeWidth="2"
        />
        <image
          href="/logo_white.png"
          x={C - 56}
          y={C - 53}
          width="112"
          height="106"
        />

        {/* Pointer (12 o'clock) */}
        <g
          ref={pointerRef}
          className="live-pointer"
          filter={`url(#glow-${uid})`}
        >
          <path
            d="M 462 6 L 538 6 Q 548 6 543 16 L 506 92 Q 500 102 494 92 L 457 16 Q 452 6 462 6 Z"
            fill="#00bbd9"
            stroke="#f1f5f9"
            strokeWidth="5"
            strokeLinejoin="round"
          />
          <circle cx={C} cy="28" r="9" fill="#0b0f19" />
        </g>
      </svg>
    </div>
  );
}
