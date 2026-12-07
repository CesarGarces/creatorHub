"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createRouletteSounds,
  type RouletteSounds,
} from "@/lib/live/roulette-sounds";
import { SUSPENSE_FROM } from "@/lib/live/timeline";

const MUTE_KEY = "creatorhub:live:sound";

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === "off";
  } catch {
    return false;
  }
}

export interface UseRouletteSounds {
  sounds: RouletteSounds;
  muted: boolean;
  /** Audio is allowed by the browser (a gesture happened). */
  unlocked: boolean;
  /** Toggle from a click: unmuting also unlocks audio. */
  toggleMuted: () => void;
  /** Call from a click/keypress handler (Join, Spin…). */
  unlock: () => void;
}

/**
 * Roulette sounds for a page. Audio unlocks on the first tap/keypress
 * anywhere (browsers require a gesture); the mute choice is remembered.
 */
export function useRouletteSounds(): UseRouletteSounds {
  const sounds = useMemo(() => createRouletteSounds(), []);
  const [muted, setMuted] = useState(false);
  const [unlocked, setUnlocked] = useState(false);

  useEffect(() => {
    const initial = readMuted();
    setMuted(initial);
    sounds.setMuted(initial);
    return () => sounds.dispose();
  }, [sounds]);

  const unlock = useCallback(() => {
    void sounds.unlock().then(setUnlocked);
  }, [sounds]);

  // Any first interaction with the page unlocks audio.
  useEffect(() => {
    if (unlocked) return;
    const onGesture = () => unlock();
    window.addEventListener("pointerdown", onGesture, { once: true });
    window.addEventListener("keydown", onGesture, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
  }, [unlocked, unlock]);

  const toggleMuted = useCallback(() => {
    setMuted((current) => {
      const next = !current;
      sounds.setMuted(next);
      try {
        window.localStorage.setItem(MUTE_KEY, next ? "off" : "on");
      } catch {
        // storage disabled: the choice lasts for this page only
      }
      if (!next) unlock();
      return next;
    });
  }, [sounds, unlock]);

  return { sounds, muted, unlocked, toggleMuted, unlock };
}

/**
 * Spin sounds scheduled from the plan, on the server clock, so every
 * screen plays them at the same moment: the launch "whoosh" when the wheel
 * starts moving (`startsAt`), then the suspense layer for the last stretch,
 * ending exactly when the wheel stops. A late joiner skips what's past.
 */
export function useSpinStartSound(
  sounds: RouletteSounds,
  spin: { spinId: string; startsAt: number; durationMs: number } | null,
  serverNow: () => number,
): void {
  const spinId = spin?.spinId ?? null;
  const startsAt = spin?.startsAt ?? 0;
  const durationMs = spin?.durationMs ?? 0;
  useEffect(() => {
    if (!spinId) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const toStart = startsAt - serverNow();
    if (toStart > -300) {
      timers.push(setTimeout(() => sounds.spinStart(), Math.max(0, toStart)));
    }
    const suspenseAt = startsAt + durationMs * SUSPENSE_FROM;
    const endsAt = startsAt + durationMs;
    const toSuspense = suspenseAt - serverNow();
    if (toSuspense > -300) {
      timers.push(
        setTimeout(
          () => {
            sounds.suspense((endsAt - serverNow()) / 1000);
          },
          Math.max(0, toSuspense),
        ),
      );
    }
    return () => timers.forEach(clearTimeout);
  }, [spinId, startsAt, durationMs, sounds, serverNow]);
}
