// Shared test fixtures — plain factory functions, no classes.

import {
  createLiveEngine,
  type LiveEngineOptions,
  type LiveHost,
} from "../../runtime/live-engine";
import type { Audience, LiveTransport } from "../../runtime/transport";
import type {
  KickReason,
  LiveServerMessage,
  RoomSnapshot,
} from "../../shared/protocol";
import { createSeededRandom } from "../../shared/random";
import type { RouletteConfig } from "../../shared/roulette-config";
import { validateRouletteConfig } from "../../shared/roulette-config";
import type { MachineContext } from "../../machine/roulette-machine";

export const SECRET = "live-engine-test-secret-0123456789abcdef";
export const OTHER_SECRET = "another-live-engine-secret-0123456789abc";
export const BASE_URL = "https://app.creatorhub.test";

export const IBAI: LiveHost = { id: "host-ibai", displayName: "Ibai" };

export function textSlots(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `donate $${i + 1}`);
}

export function textConfig(n: number): RouletteConfig {
  const r = validateRouletteConfig({ mode: "text", slots: textSlots(n) });
  if (!r.ok) throw new Error("fixture config invalid");
  return r.value;
}

export function machineCtx(
  now: number,
  seed = 42,
  leadInMs = 500,
): MachineContext {
  let n = 0;
  return {
    now,
    random: createSeededRandom(seed),
    newId: (prefix) => `${prefix}_${++n}`,
    leadInMs,
  };
}

export interface Recorded {
  roomId: string;
  audience: Audience;
  message: LiveServerMessage;
  volatile: boolean;
}

/** In-memory transport that records everything the engine emits. */
export function createRecordingTransport() {
  const broadcasts: Recorded[] = [];
  const sent: Array<{ connectionId: string; message: LiveServerMessage }> = [];
  const kicked: Array<{ connectionId: string; reason: KickReason }> = [];
  const transport: LiveTransport = {
    broadcast: (roomId, audience, message, { volatile }) =>
      broadcasts.push({ roomId, audience, message, volatile }),
    send: (connectionId, message) => sent.push({ connectionId, message }),
    disconnect: (connectionId, reason) => kicked.push({ connectionId, reason }),
  };
  const ofEvent = (event: string) =>
    broadcasts.filter((b) => b.message.event === event);
  const clear = () => {
    broadcasts.length = 0;
    sent.length = 0;
    kicked.length = 0;
  };
  return { transport, broadcasts, sent, kicked, ofEvent, clear };
}

/** Engine + recording transport + helpers to join/host with fresh ids. */
export function setupEngine(overrides: Partial<LiveEngineOptions> = {}) {
  const recorder = createRecordingTransport();
  let seq = 0;
  const engine = createLiveEngine({
    tokenSecrets: [SECRET],
    publicBaseUrl: BASE_URL,
    random: createSeededRandom(7),
    ...overrides,
  });
  engine.bindTransport(recorder.transport);

  const createRoom = (
    config: unknown = { mode: "text", slots: textSlots(6) },
    host: LiveHost = IBAI,
  ) => {
    const r = engine.createRoom({ host, config });
    if (!r.ok) throw new Error(`createRoom failed: ${r.error.code}`);
    return r.value;
  };

  const connectHost = (hostToken: string) => {
    const admission = engine.admit({
      auth: { token: hostToken },
      ip: "10.0.0.1",
    });
    if (!admission.ok)
      throw new Error(`host admit failed: ${admission.error.code}`);
    const id = `host-conn-${++seq}`;
    const r = engine.connect(id, admission.value);
    if (!r.ok) throw new Error(`host connect failed: ${r.error.code}`);
    return { id, snapshot: r.value.snapshot };
  };

  const joinViewer = (
    joinToken: string,
    name = `viewer ${seq + 1}`,
    ip = `192.168.${(seq >> 8) & 255}.${seq & 255}`,
  ): { id: string; snapshot: RoomSnapshot } => {
    const admission = engine.admit({ auth: { token: joinToken, name }, ip });
    if (!admission.ok)
      throw new Error(`viewer admit failed: ${admission.error.code}`);
    const id = `viewer-conn-${++seq}`;
    const r = engine.connect(id, admission.value);
    if (!r.ok) throw new Error(`viewer connect failed: ${r.error.code}`);
    return { id, snapshot: r.value.snapshot };
  };

  return { engine, recorder, createRoom, connectHost, joinViewer };
}
