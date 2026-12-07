"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ClientRoomState,
  SpinResult,
} from "@creator-hub/live-engine/client";

/**
 * When to play the big result reveal: only for a spin this screen watched
 * (it saw the SPINNING phase). Someone who opens the link after the wheel
 * stopped sees the result card, not a celebration of the past.
 */
export function useResultReveal(state: ClientRoomState | null): {
  reveal: SpinResult | null;
  dismiss: () => void;
} {
  const watched = useRef<string | null>(null);
  const [reveal, setReveal] = useState<SpinResult | null>(null);

  const phase = state?.phase;
  const spinId = state?.spin?.spinId ?? null;
  const result = state?.lastResult ?? null;

  useEffect(() => {
    if (phase === "SPINNING" && spinId) {
      watched.current = spinId;
      setReveal(null);
    }
  }, [phase, spinId]);

  useEffect(() => {
    if (phase === "RESULT" && result && result.spinId === watched.current) {
      watched.current = null;
      setReveal(result);
    }
    if (phase === "IDLE" || phase === "CLOSED") setReveal(null);
  }, [phase, result]);

  const dismiss = useCallback(() => setReveal(null), []);
  return { reveal, dismiss };
}
