"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@creator-hub/ui";

const TOP_PAUSE_MS = 1400;
const BOTTOM_PAUSE_MS = 1600;
const RETURN_MS = 450;
const MIN_SCROLL_MS = 900;
const PIXELS_PER_SECOND = 26;

interface AutoScrollTextProps {
  text: string;
  className?: string;
}

export function AutoScrollText({ text, className }: AutoScrollTextProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLParagraphElement>(null);
  const pausedRef = useRef(false);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;

    const reducedMotion =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    let raf = 0;
    let phase: "top" | "down" | "bottom" | "up" = "top";
    let phaseStart = performance.now();
    let startScroll = 0;
    let isOverflowing = false;

    const setOverflow = (next: boolean) => {
      if (isOverflowing === next) return;
      isOverflowing = next;
      setOverflowing(next);
    };

    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    const frame = (now: number) => {
      raf = 0;
      const distance = viewport.scrollHeight - viewport.clientHeight;
      const reduce = reducedMotion?.matches ?? false;
      if (distance <= 1 || reduce) {
        viewport.scrollTop = 0;
        setOverflow(false);
        return;
      }
      setOverflow(true);

      if (pausedRef.current) {
        startScroll = viewport.scrollTop;
        phaseStart = now;
        phase =
          startScroll <= 1
            ? "top"
            : startScroll >= distance - 1
              ? "bottom"
              : "down";
        raf = requestAnimationFrame(frame);
        return;
      }

      const elapsed = now - phaseStart;
      if (phase === "top") {
        viewport.scrollTop = 0;
        if (elapsed >= TOP_PAUSE_MS) {
          phase = "down";
          startScroll = 0;
          phaseStart = now;
        }
      } else if (phase === "down") {
        const remaining = distance - startScroll;
        const duration = Math.max(
          MIN_SCROLL_MS,
          (remaining / PIXELS_PER_SECOND) * 1000,
        );
        const progress = Math.min(1, elapsed / duration);
        viewport.scrollTop = startScroll + remaining * progress;
        if (progress >= 1) {
          phase = "bottom";
          phaseStart = now;
        }
      } else if (phase === "bottom") {
        viewport.scrollTop = distance;
        if (elapsed >= BOTTOM_PAUSE_MS) {
          phase = "up";
          startScroll = distance;
          phaseStart = now;
        }
      } else {
        const progress = Math.min(1, elapsed / RETURN_MS);
        const eased = 1 - (1 - progress) ** 3;
        viewport.scrollTop = startScroll * (1 - eased);
        if (progress >= 1) {
          viewport.scrollTop = 0;
          phase = "top";
          phaseStart = now;
        }
      }
      raf = requestAnimationFrame(frame);
    };

    const restart = () => {
      stop();
      viewport.scrollTop = 0;
      phase = "top";
      startScroll = 0;
      phaseStart = performance.now();
      raf = requestAnimationFrame(frame);
    };

    restart();

    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(restart);
    observer?.observe(viewport);
    observer?.observe(content);
    reducedMotion?.addEventListener("change", restart);

    return () => {
      stop();
      observer?.disconnect();
      reducedMotion?.removeEventListener("change", restart);
    };
  }, [text]);

  return (
    <div
      ref={viewportRef}
      tabIndex={overflowing ? 0 : undefined}
      onMouseEnter={() => {
        pausedRef.current = true;
      }}
      onMouseLeave={() => {
        pausedRef.current = false;
      }}
      onTouchStart={() => {
        pausedRef.current = true;
      }}
      onTouchEnd={() => {
        pausedRef.current = false;
      }}
      onTouchCancel={() => {
        pausedRef.current = false;
      }}
      onFocus={() => {
        pausedRef.current = true;
      }}
      onBlur={() => {
        pausedRef.current = false;
      }}
      className={cn(
        "overflow-y-auto overscroll-contain scrollbar-none focus-visible:outline-none",
        className,
      )}
    >
      <p ref={contentRef}>{text}</p>
    </div>
  );
}
