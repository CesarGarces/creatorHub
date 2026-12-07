"use client";

import { useEffect } from "react";
import { cn } from "@creator-hub/ui";
import {
  WHEEL_PALETTE,
  type SpinResult,
} from "@creator-hub/live-engine/client";
import { useI18n } from "@/i18n/i18n-provider";
import { Confetti } from "./confetti";

export const REVEAL_DURATION_MS = 4500;

/**
 * The finish: when the wheel stops, the winner takes the screen — a flash,
 * light rays in the winning color, "And the result is…", the winning slot
 * slamming in big, a confetti burst — then it steps aside for the result
 * card. Tap / Esc skips it. `contained` fits inside a panel (host view).
 */
export function ResultReveal({
  result,
  mode,
  spinNumber,
  variant = "fullscreen",
  onDone,
}: {
  result: SpinResult;
  mode: "colors" | "text";
  spinNumber: number;
  variant?: "fullscreen" | "contained";
  onDone: () => void;
}) {
  const { t } = useI18n();
  const color = result.segment.color;
  const isHex =
    mode === "colors" && result.segment.label === color.toUpperCase();

  useEffect(() => {
    const timer = setTimeout(onDone, REVEAL_DURATION_MS);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onDone();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [onDone]);

  const contained = variant === "contained";
  return (
    <div
      role="presentation"
      onClick={onDone}
      data-testid="result-reveal"
      className={cn(
        "z-50 flex cursor-pointer items-center justify-center overflow-hidden animate-live-reveal-out",
        contained ? "absolute inset-0 rounded-2xl" : "fixed inset-0",
      )}
      style={{ animationDelay: `${REVEAL_DURATION_MS - 450}ms` }}
    >
      {/* Backdrop + flash */}
      <div
        aria-hidden
        className={cn(
          "absolute inset-0 backdrop-blur-sm animate-fade-in",
          contained ? "bg-bg/80" : "bg-bg/90",
        )}
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-white animate-live-flash"
      />

      {/* Light rays in the winning color */}
      <div
        aria-hidden
        className="live-reveal-rays absolute left-1/2 top-1/2 aspect-square w-[160vmax] -translate-x-1/2 -translate-y-1/2"
        style={{
          background: `repeating-conic-gradient(from 0deg, ${color}55 0deg 7deg, transparent 7deg 20deg)`,
          maskImage: "radial-gradient(circle, black 0%, transparent 55%)",
          WebkitMaskImage: "radial-gradient(circle, black 0%, transparent 55%)",
        }}
      />
      <div
        aria-hidden
        className="absolute left-1/2 top-1/2 h-[70vmin] w-[70vmin] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl animate-live-glow"
        style={{
          background: `radial-gradient(circle, ${color}aa, transparent 65%)`,
        }}
      />

      <Confetti
        colors={[color, ...WHEEL_PALETTE, "#ffffff"]}
        count={contained ? 110 : 200}
      />

      {/* The winner */}
      <div className="relative flex max-w-[92%] flex-col items-center px-4 text-center">
        <p
          className="text-xs font-bold uppercase tracking-[0.35em] text-primary animate-live-rise sm:text-sm"
          style={{ textShadow: "0 0 18px rgba(0,187,217,.6)" }}
        >
          {t("games.live.reveal.eyebrow")}
        </p>
        <div
          className="relative mb-4 mt-5 animate-live-slam"
          style={{ animationDelay: "250ms" }}
        >
          <span
            aria-hidden
            className="absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full animate-live-ring sm:h-36 sm:w-36"
            style={{ boxShadow: `0 0 0 6px ${color}, 0 0 60px 12px ${color}` }}
          />
          <span
            aria-hidden
            className="relative mx-auto block h-16 w-16 rounded-2xl ring-4 ring-white shadow-2xl sm:h-20 sm:w-20"
            style={{ backgroundColor: color, boxShadow: `0 0 50px ${color}` }}
          />
        </div>
        <p
          className={cn(
            "relative break-words font-extrabold leading-none text-white animate-live-slam",
            contained
              ? "text-4xl sm:text-5xl"
              : "text-5xl sm:text-7xl lg:text-8xl",
            isHex && "font-mono",
          )}
          style={{
            animationDelay: "380ms",
            textShadow: `0 0 28px ${color}, 0 0 60px ${color}aa, 0 4px 0 rgba(0,0,0,.35)`,
          }}
        >
          {result.segment.label}
        </p>
        <p
          className="mt-5 text-sm font-semibold text-text-muted animate-live-rise"
          style={{ animationDelay: "700ms" }}
        >
          {t("games.live.spinNumber", { count: spinNumber })}
        </p>
        <p
          className="mt-6 text-xs text-text-dim animate-live-rise"
          style={{ animationDelay: "1400ms" }}
        >
          {t("games.live.reveal.tapToContinue")}
        </p>
      </div>
    </div>
  );
}
