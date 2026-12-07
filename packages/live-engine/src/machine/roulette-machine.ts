// ============================================================
// Roulette state machine — pure and deterministic.
//
//   transition(state, event, ctx) → { state', effects[] } | error
//
// - No I/O, no clocks, no Math.random: time, randomness and ids come
//   from `ctx`. Same (state, event, ctx) ⇒ same output, so a session
//   can be replayed from its event log and tests are exact.
// - The transition table below is DATA: tests walk every
//   (phase × event) pair against it.
// - Permissions are enforced here too (defense in depth): the engine
//   checks the connection's role first, the machine re-checks the actor.
// - Effects describe what happened; the runtime turns them into
//   broadcasts, timers and domain events.
//
// Mirrors the platform's tool-job machine
// (IDLE → GENERATING → REVEALING → READY):
//
//              SPIN (host)               SETTLE (system, at endsAt)
//   ┌──────┐ ────────────▶ ┌──────────┐ ─────────────────────────▶ ┌────────┐
//   │ IDLE │               │ SPINNING │                            │ RESULT │
//   └──────┘ ◀──────────── └──────────┘ ◀───────────────────────── └────────┘
//      ▲ │   UPDATE_CONFIG                     SPIN (host, "spin again")  │
//      │ └──── (host) ──┐                                                 │
//      └────────────────┴──────── RESET / UPDATE_CONFIG (host) ───────────┘
//
//   IDLE | SPINNING | RESULT ── CLOSE (host | system) ──▶ CLOSED (terminal)
// ============================================================

import { fail, type LiveError } from "../shared/errors";
import type { CloseReason, RoomPhase, SpinResult } from "../shared/protocol";
import type { RandomSource } from "../shared/random";
import type { RouletteConfig } from "../shared/roulette-config";
import {
  drawSpinPlan,
  normalizeDegrees,
  spinEndsAt,
  type SpinPlan,
} from "../shared/spin-math";

export type Actor = "host" | "viewer" | "system";

export interface RouletteGameState {
  roomId: string;
  phase: RoomPhase;
  config: RouletteConfig;
  configVersion: number;
  /** Wheel rest angle (deg, normalized [0, 360)). */
  rotation: number;
  /** The running spin — non-null exactly when phase === "SPINNING". */
  spin: SpinPlan | null;
  lastResult: SpinResult | null;
  spinCount: number;
  closedReason: CloseReason | null;
  /** Bumped by every accepted transition; used as the broadcast `seq`. */
  version: number;
}

export type MachineEvent =
  | { type: "SPIN"; actor: Actor }
  | { type: "SETTLE"; actor: Actor; spinId: string }
  | { type: "RESET"; actor: Actor }
  | { type: "UPDATE_CONFIG"; actor: Actor; config: RouletteConfig }
  | { type: "CLOSE"; actor: Actor; reason: CloseReason };

export type MachineEventType = MachineEvent["type"];

export const MACHINE_EVENT_TYPES: readonly MachineEventType[] = [
  "SPIN",
  "SETTLE",
  "RESET",
  "UPDATE_CONFIG",
  "CLOSE",
];

export interface MachineContext {
  /** Server epoch ms. */
  now: number;
  random: RandomSource;
  newId: (prefix: string) => string;
  /** Delay before the wheel starts moving (see SPIN_TIMING.LEAD_IN_MS). */
  leadInMs: number;
}

export type MachineEffect =
  | { type: "SPIN_STARTED"; plan: SpinPlan }
  | { type: "SCHEDULE_SETTLE"; spinId: string; at: number }
  | { type: "SPIN_SETTLED"; result: SpinResult }
  | {
      type: "CONFIG_UPDATED";
      config: RouletteConfig;
      configVersion: number;
      rotation: number;
    }
  | { type: "RESET" }
  | { type: "CLOSED"; reason: CloseReason };

export type TransitionResult =
  | { ok: true; state: RouletteGameState; effects: MachineEffect[] }
  | { ok: false; error: LiveError };

/** Valid transitions: phase → event → next phase. Absent = invalid. */
export const TRANSITIONS: Readonly<
  Record<RoomPhase, Readonly<Partial<Record<MachineEventType, RoomPhase>>>>
> = {
  IDLE: { SPIN: "SPINNING", UPDATE_CONFIG: "IDLE", CLOSE: "CLOSED" },
  SPINNING: { SETTLE: "RESULT", CLOSE: "CLOSED" },
  RESULT: {
    SPIN: "SPINNING",
    RESET: "IDLE",
    UPDATE_CONFIG: "IDLE",
    CLOSE: "CLOSED",
  },
  CLOSED: {},
};

/** Who may raise each event. Viewers appear nowhere: read-only. */
export const EVENT_ACTORS: Readonly<
  Record<MachineEventType, readonly Actor[]>
> = {
  SPIN: ["host"],
  SETTLE: ["system"],
  RESET: ["host"],
  UPDATE_CONFIG: ["host"],
  CLOSE: ["host", "system"],
};

export function createInitialGameState(
  roomId: string,
  config: RouletteConfig,
): RouletteGameState {
  return {
    roomId,
    phase: "IDLE",
    config,
    configVersion: 1,
    rotation: 0,
    spin: null,
    lastResult: null,
    spinCount: 0,
    closedReason: null,
    version: 0,
  };
}

export function nextPhase(
  phase: RoomPhase,
  type: MachineEventType,
): RoomPhase | null {
  return TRANSITIONS[phase][type] ?? null;
}

export function transition(
  state: RouletteGameState,
  event: MachineEvent,
  ctx: MachineContext,
): TransitionResult {
  if (!EVENT_ACTORS[event.type].includes(event.actor)) {
    return fail("FORBIDDEN", `${event.actor} cannot ${event.type}`);
  }
  const to = nextPhase(state.phase, event.type);
  if (to === null) {
    return fail(
      state.phase === "CLOSED" ? "ROOM_CLOSED" : "INVALID_TRANSITION",
      `${event.type} is not allowed while ${state.phase}`,
    );
  }
  const version = state.version + 1;

  switch (event.type) {
    case "SPIN": {
      const plan = drawSpinPlan(ctx.random, {
        spinId: ctx.newId("spin"),
        configVersion: state.configVersion,
        segmentCount: state.config.segments.length,
        fromRotation: state.rotation,
        startsAt: ctx.now + ctx.leadInMs,
        durationMs: state.config.spinDurationMs,
      });
      return {
        ok: true,
        state: { ...state, phase: to, spin: plan, version },
        effects: [
          { type: "SPIN_STARTED", plan },
          {
            type: "SCHEDULE_SETTLE",
            spinId: plan.spinId,
            at: spinEndsAt(plan),
          },
        ],
      };
    }

    case "SETTLE": {
      const plan = state.spin!;
      if (event.spinId !== plan.spinId) {
        return fail("INVALID_TRANSITION", "Stale settle for another spin");
      }
      // The result is never revealed before every wheel has stopped.
      if (ctx.now < spinEndsAt(plan)) {
        return fail("INVALID_TRANSITION", "The wheel is still spinning");
      }
      const rotation = normalizeDegrees(plan.toRotation);
      const result: SpinResult = {
        spinId: plan.spinId,
        winningIndex: plan.winningIndex,
        segment: state.config.segments[plan.winningIndex]!,
        rotation,
        settledAt: ctx.now,
      };
      return {
        ok: true,
        state: {
          ...state,
          phase: to,
          spin: null,
          rotation,
          lastResult: result,
          spinCount: state.spinCount + 1,
          version,
        },
        effects: [{ type: "SPIN_SETTLED", result }],
      };
    }

    case "RESET":
      return {
        ok: true,
        state: { ...state, phase: to, lastResult: null, version },
        effects: [{ type: "RESET" }],
      };

    case "UPDATE_CONFIG": {
      const configVersion = state.configVersion + 1;
      return {
        ok: true,
        state: {
          ...state,
          phase: to,
          config: event.config,
          configVersion,
          lastResult: null,
          version,
        },
        effects: [
          {
            type: "CONFIG_UPDATED",
            config: event.config,
            configVersion,
            rotation: state.rotation,
          },
        ],
      };
    }

    case "CLOSE": {
      const hostReason = event.reason === "host_closed";
      if ((event.actor === "host") !== hostReason) {
        return fail(
          "FORBIDDEN",
          `${event.actor} cannot close as ${event.reason}`,
        );
      }
      return {
        ok: true,
        state: {
          ...state,
          phase: to,
          spin: null,
          closedReason: event.reason,
          version,
        },
        effects: [{ type: "CLOSED", reason: event.reason }],
      };
    }
  }
}
