import { describe, expect, it } from "vitest";
import {
  createInitialGameState,
  EVENT_ACTORS,
  MACHINE_EVENT_TYPES,
  transition,
  TRANSITIONS,
  type Actor,
  type MachineEvent,
  type MachineEventType,
  type RouletteGameState,
} from "../machine/roulette-machine";
import { ROOM_PHASES, type RoomPhase } from "../shared/protocol";
import { segmentIndexAtRotation, spinEndsAt } from "../shared/spin-math";
import { machineCtx, textConfig } from "./helpers/fixtures";

const T0 = 1_700_000_000_000;

function stateIn(phase: RoomPhase): RouletteGameState {
  let state = createInitialGameState("room-1", textConfig(6));
  if (phase === "IDLE") return state;
  const spun = transition(
    state,
    { type: "SPIN", actor: "host" },
    machineCtx(T0),
  );
  if (!spun.ok) throw new Error("spin failed");
  state = spun.state;
  if (phase === "SPINNING") return state;
  if (phase === "RESULT") {
    const settled = transition(
      state,
      { type: "SETTLE", actor: "system", spinId: state.spin!.spinId },
      machineCtx(spinEndsAt(state.spin!)),
    );
    if (!settled.ok) throw new Error("settle failed");
    return settled.state;
  }
  const closed = transition(
    state,
    { type: "CLOSE", actor: "host", reason: "host_closed" },
    machineCtx(T0),
  );
  if (!closed.ok) throw new Error("close failed");
  return closed.state;
}

/** A well-formed event of each type, raised by an allowed actor. */
function eventFor(
  type: MachineEventType,
  state: RouletteGameState,
): MachineEvent {
  switch (type) {
    case "SPIN":
      return { type, actor: "host" };
    case "SETTLE":
      return { type, actor: "system", spinId: state.spin?.spinId ?? "none" };
    case "RESET":
      return { type, actor: "host" };
    case "UPDATE_CONFIG":
      return { type, actor: "host", config: textConfig(10) };
    case "CLOSE":
      return { type, actor: "host", reason: "host_closed" };
  }
}

/** Late enough for any pending spin to have finished. */
function ctxAfterSpin(state: RouletteGameState) {
  return machineCtx(state.spin ? spinEndsAt(state.spin) : T0);
}

describe("roulette machine — transition table", () => {
  it("starts IDLE at version 0 with config version 1", () => {
    const s = createInitialGameState("room-1", textConfig(3));
    expect(s).toMatchObject({
      phase: "IDLE",
      version: 0,
      configVersion: 1,
      rotation: 0,
      spin: null,
      lastResult: null,
      spinCount: 0,
    });
  });

  const matrix = ROOM_PHASES.flatMap((phase) =>
    MACHINE_EVENT_TYPES.map((type) => ({
      phase,
      type,
      expected: TRANSITIONS[phase][type] ?? null,
    })),
  );

  it.each(matrix)("$phase + $type → $expected", ({ phase, type, expected }) => {
    const state = stateIn(phase);
    const result = transition(
      state,
      eventFor(type, state),
      ctxAfterSpin(state),
    );
    if (expected === null) {
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe(
          phase === "CLOSED" ? "ROOM_CLOSED" : "INVALID_TRANSITION",
        );
      }
      return;
    }
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.phase).toBe(expected);
      expect(result.state.version).toBe(state.version + 1);
    }
  });

  it("CLOSED is terminal: no event leaves it", () => {
    const closed = stateIn("CLOSED");
    for (const type of MACHINE_EVENT_TYPES) {
      const r = transition(closed, eventFor(type, closed), machineCtx(T0));
      expect(r.ok).toBe(false);
    }
  });

  it("a rejected event never mutates the input state", () => {
    const state = stateIn("SPINNING");
    const frozen = structuredClone(state);
    transition(state, { type: "SPIN", actor: "host" }, machineCtx(T0));
    transition(state, { type: "RESET", actor: "host" }, machineCtx(T0));
    expect(state).toEqual(frozen);
  });
});

describe("roulette machine — permissions (defense in depth)", () => {
  const actors: Actor[] = ["host", "viewer", "system"];
  const cases = MACHINE_EVENT_TYPES.flatMap((type) =>
    actors.map((actor) => ({
      type,
      actor,
      allowed: EVENT_ACTORS[type].includes(actor),
    })),
  );

  it.each(cases)(
    "$actor → $type allowed=$allowed",
    ({ type, actor, allowed }) => {
      const phase: RoomPhase =
        type === "SETTLE" ? "SPINNING" : type === "RESET" ? "RESULT" : "IDLE";
      const state = stateIn(phase);
      const base = eventFor(type, state);
      const event = {
        ...base,
        actor,
        ...(type === "CLOSE"
          ? { reason: actor === "system" ? "expired" : "host_closed" }
          : {}),
      } as MachineEvent;
      const r = transition(state, event, ctxAfterSpin(state));
      if (allowed) expect(r.ok).toBe(true);
      else expect(r.ok ? "ok" : r.error.code).toBe("FORBIDDEN");
    },
  );

  it("viewers can raise no event at all", () => {
    for (const type of MACHINE_EVENT_TYPES) {
      expect(EVENT_ACTORS[type]).not.toContain("viewer");
    }
  });

  it("the host can't pretend a room expired, the system can't claim host_closed", () => {
    const s = stateIn("IDLE");
    const a = transition(
      s,
      { type: "CLOSE", actor: "host", reason: "expired" },
      machineCtx(T0),
    );
    const b = transition(
      s,
      { type: "CLOSE", actor: "system", reason: "host_closed" },
      machineCtx(T0),
    );
    expect(a.ok || b.ok).toBe(false);
  });
});

describe("roulette machine — spin lifecycle", () => {
  it("SPIN draws a plan that starts after the lead-in and schedules its settle", () => {
    const r = transition(
      stateIn("IDLE"),
      { type: "SPIN", actor: "host" },
      machineCtx(T0, 1, 500),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const plan = r.state.spin!;
    expect(plan.startsAt).toBe(T0 + 500);
    expect(plan.durationMs).toBe(6000);
    expect(plan.configVersion).toBe(1);
    expect(r.effects).toEqual([
      { type: "SPIN_STARTED", plan },
      {
        type: "SCHEDULE_SETTLE",
        spinId: plan.spinId,
        at: plan.startsAt + 6000,
      },
    ]);
  });

  it("SETTLE reveals exactly the winner drawn at SPIN time", () => {
    const spinning = stateIn("SPINNING");
    const plan = spinning.spin!;
    const r = transition(
      spinning,
      { type: "SETTLE", actor: "system", spinId: plan.spinId },
      machineCtx(spinEndsAt(plan)),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.lastResult!.winningIndex).toBe(plan.winningIndex);
    expect(r.state.lastResult!.segment).toEqual(
      spinning.config.segments[plan.winningIndex],
    );
    expect(segmentIndexAtRotation(r.state.rotation, 6)).toBe(plan.winningIndex);
    expect(r.state.spinCount).toBe(1);
    expect(r.state.spin).toBeNull();
  });

  it("never reveals the result before the animation ends", () => {
    const spinning = stateIn("SPINNING");
    const plan = spinning.spin!;
    const early = transition(
      spinning,
      { type: "SETTLE", actor: "system", spinId: plan.spinId },
      machineCtx(spinEndsAt(plan) - 1),
    );
    expect(early.ok ? "ok" : early.error.code).toBe("INVALID_TRANSITION");
  });

  it("ignores a stale SETTLE from another spin", () => {
    const spinning = stateIn("SPINNING");
    const r = transition(
      spinning,
      { type: "SETTLE", actor: "system", spinId: "spin_old" },
      machineCtx(spinEndsAt(spinning.spin!)),
    );
    expect(r.ok ? "ok" : r.error.code).toBe("INVALID_TRANSITION");
  });

  it("spin again from RESULT continues from the previous rest angle", () => {
    const result = stateIn("RESULT");
    const r = transition(
      result,
      { type: "SPIN", actor: "host" },
      machineCtx(T0 + 60_000, 99),
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.spin!.fromRotation).toBe(result.rotation);
  });

  it("UPDATE_CONFIG bumps the config version and clears the last result", () => {
    const result = stateIn("RESULT");
    const r = transition(
      result,
      { type: "UPDATE_CONFIG", actor: "host", config: textConfig(12) },
      machineCtx(T0),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state).toMatchObject({
      phase: "IDLE",
      configVersion: 2,
      lastResult: null,
    });
    expect(r.state.config.segments).toHaveLength(12);
  });

  it("is deterministic: same state, event and context give the same output", () => {
    const s = stateIn("IDLE");
    const a = transition(
      s,
      { type: "SPIN", actor: "host" },
      machineCtx(T0, 1234),
    );
    const b = transition(
      s,
      { type: "SPIN", actor: "host" },
      machineCtx(T0, 1234),
    );
    expect(a).toEqual(b);
  });

  it("replaying an event log rebuilds the same state (JSON-safe state)", () => {
    const log: Array<{ event: MachineEvent; at: number }> = [];
    let state = createInitialGameState("room-1", textConfig(8));
    let t = T0;
    for (let round = 0; round < 5; round++) {
      const spin = { type: "SPIN", actor: "host" } as const;
      log.push({ event: spin, at: t });
      const s1 = transition(state, spin, machineCtx(t, 500 + round));
      if (!s1.ok) throw new Error();
      t = spinEndsAt(s1.state.spin!);
      const settle = {
        type: "SETTLE",
        actor: "system",
        spinId: s1.state.spin!.spinId,
      } as const;
      log.push({ event: settle, at: t });
      const s2 = transition(s1.state, settle, machineCtx(t, 500 + round));
      if (!s2.ok) throw new Error();
      state = JSON.parse(JSON.stringify(s2.state));
      t += 10_000;
    }
    let replay = createInitialGameState("room-1", textConfig(8));
    log.forEach(({ event, at }, i) => {
      const r = transition(
        replay,
        event,
        machineCtx(at, 500 + Math.floor(i / 2)),
      );
      if (!r.ok) throw new Error(r.error.message);
      replay = r.state;
    });
    expect(replay).toEqual(state);
    expect(state.spinCount).toBe(5);
  });
});
