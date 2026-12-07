"use client";

import { useEffect, useRef } from "react";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vr: number;
  color: string;
  shape: 0 | 1 | 2; // rect · circle · ribbon
}

/**
 * Canvas confetti burst (no dependency). Two cannons from the lower
 * corners plus a burst from the center, gravity and air drag, fading out
 * at the end. Renders nothing with prefers-reduced-motion.
 */
export function Confetti({
  colors,
  count = 180,
  durationMs = 3200,
  className,
}: {
  colors: string[];
  count?: number;
  durationMs?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
    };
    resize();
    const w = canvas.width;
    const h = canvas.height;
    const palette = colors.length > 0 ? colors : ["#00bbd9"];

    const particles: Particle[] = [];
    const spawn = (
      x: number,
      y: number,
      angle: number,
      spread: number,
      power: number,
      n: number,
    ) => {
      for (let i = 0; i < n; i++) {
        const a = angle + (Math.random() - 0.5) * spread;
        const v = power * (0.55 + Math.random() * 0.6) * dpr;
        particles.push({
          x,
          y,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          size: (6 + Math.random() * 8) * dpr,
          rot: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 0.35,
          color: palette[i % palette.length]!,
          shape: (i % 3) as 0 | 1 | 2,
        });
      }
    };
    const side = Math.floor(count * 0.35);
    spawn(0, h, -Math.PI / 3, 0.7, 22, side);
    spawn(w, h, (-2 * Math.PI) / 3, 0.7, 22, side);
    spawn(w / 2, h * 0.45, -Math.PI / 2, Math.PI * 2, 14, count - 2 * side);

    const start = performance.now();
    let previous = start;
    let raf = 0;
    const frame = (t: number) => {
      const elapsed = t - start;
      // Time-based physics (in 60 fps "steps"): the same motion on a
      // 120 Hz phone, a 60 Hz laptop or a struggling device.
      const steps = Math.min(4, Math.max(0, (t - previous) / (1000 / 60)));
      previous = t;
      const drag = Math.pow(0.985, steps);
      ctx.clearRect(0, 0, w, h);
      const fade = Math.min(
        1,
        Math.max(0, (durationMs - elapsed) / (durationMs * 0.3)),
      );
      for (const p of particles) {
        p.vy += 0.35 * dpr * steps; // gravity
        p.vx *= drag; // air drag
        p.vy *= drag;
        p.x += p.vx * steps;
        p.y += p.vy * steps;
        p.rot += p.vr * steps;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.shape === 1) {
          ctx.beginPath();
          ctx.arc(0, 0, p.size / 2.4, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 2) {
          ctx.fillRect(-p.size / 2, -p.size / 8, p.size * 1.4, p.size / 4);
        } else {
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, (p.size * 2) / 3);
        }
        ctx.restore();
      }
      if (elapsed < durationMs) raf = requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, w, h);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [colors, count, durationMs]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={
        className ?? "pointer-events-none absolute inset-0 h-full w-full"
      }
    />
  );
}
