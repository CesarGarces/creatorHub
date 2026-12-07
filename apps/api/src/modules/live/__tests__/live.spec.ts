/**
 * Live games module (§14j): REST for the creator, `/live` for viewers.
 * The engine itself is covered by packages/live-engine (234 tests); this
 * checks the API wiring: guards, limits, host identity, error mapping,
 * secrets and the namespace binding.
 */
import "reflect-metadata";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { HttpException } from "@nestjs/common";
import { Server } from "socket.io";
import { io as connect } from "socket.io-client";
import { IS_PUBLIC_KEY, JwtAuthGuard } from "@creator-hub/auth";
import {
  createLiveEngine,
  LIVE_NAMESPACE,
  LIVE_WS_EVENTS,
  type LiveEngine,
} from "@creator-hub/live-engine";

const db = vi.hoisted(() => ({ user: { findUnique: vi.fn() } }));
vi.mock("@creator-hub/database", () => ({ prisma: db }));

import { LiveController, LivePublicController } from "../live.controller";
import { LiveGateway } from "../live.gateway";
import { LiveService, toHttpError } from "../live.service";
import { liveTokenSecrets } from "../live-engine.provider";

const SECRET = "api-live-test-secret-0123456789abcdefgh";
const TEXT = { mode: "text", slots: ["donate $1", "donate $2"] };

let engine: LiveEngine;
beforeEach(() => {
  engine = createLiveEngine({
    tokenSecrets: [SECRET],
    publicBaseUrl: "https://app.test",
  });
  db.user.findUnique.mockReset();
});
afterEach(() => engine.dispose());

function statusOf(fn: () => unknown): number {
  try {
    fn();
  } catch (err) {
    return (err as HttpException).getStatus();
  }
  return 200;
}

describe("LiveController", () => {
  it("is for signed-in creators only, with creation throttled", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, LiveController)).toEqual([
      JwtAuthGuard,
    ]);
    const create = LiveController.prototype.create;
    expect(Reflect.getMetadata("THROTTLER:LIMITdefault", create)).toBe(10);
  });

  it("wraps results in the API envelope", async () => {
    db.user.findUnique.mockResolvedValue({
      id: "u1",
      name: "Ibai",
      email: "i@x.com",
      avatarUrl: null,
    });
    const controller = new LiveController(new LiveService(engine));
    const res = await controller.create("u1", { config: TEXT });
    expect(res.success).toBe(true);
    expect(res.data.shareUrl).toMatch(/^https:\/\/app\.test\/live\/.+#t=/);
  });
});

describe("LivePublicController (invite preview)", () => {
  it("is public (viewers have no account) and throttled", () => {
    const peek = LivePublicController.prototype.peek;
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, peek)).toBe(true);
    expect(Reflect.getMetadata("THROTTLER:LIMITdefault", peek)).toBe(30);
  });

  it("answers the host and title for a valid link, 401/410 otherwise", async () => {
    db.user.findUnique.mockResolvedValue({
      id: "u1",
      name: "Ibai",
      email: "i@x.com",
      avatarUrl: null,
    });
    const service = new LiveService(engine);
    const room = await service.createRoulette("u1", {
      ...TEXT,
      title: "Donations",
    });
    const controller = new LivePublicController(service);
    expect(controller.peek({ token: room.joinToken }).data).toMatchObject({
      title: "Donations",
      host: { displayName: "Ibai" },
    });
    expect(statusOf(() => controller.peek({ token: "forged.token" }))).toBe(
      401,
    );
    service.close("u1", room.roomId);
    expect(statusOf(() => controller.peek({ token: room.joinToken }))).toBe(
      410,
    );
  });
});

describe("LiveService", () => {
  it("the creator becomes the host, named after their profile", async () => {
    db.user.findUnique.mockResolvedValue({
      id: "u1",
      name: "Ibai",
      email: "ibai@x.com",
      avatarUrl: "https://cdn/x.png",
    });
    const room = await new LiveService(engine).createRoulette("u1", TEXT);
    const admission = engine.admit({
      auth: { token: room.hostToken },
      ip: "1.1.1.1",
    });
    if (!admission.ok) throw new Error(admission.error.code);
    const connected = engine.connect("c1", admission.value);
    expect(connected.ok && connected.value.snapshot.host).toMatchObject({
      displayName: "Ibai",
      avatarUrl: "https://cdn/x.png",
    });
  });

  it("falls back to the email name when the profile has no name", async () => {
    db.user.findUnique.mockResolvedValue({
      id: "u1",
      name: null,
      email: "auron@x.com",
      avatarUrl: null,
    });
    const room = await new LiveService(engine).createRoulette("u1", TEXT);
    const a = engine.admit({
      auth: { token: room.joinToken, name: "auron" },
      ip: "1.1.1.1",
    });
    expect(a.ok ? "ok" : a.error.code).toBe("NAME_RESERVED");
  });

  it("answers invalid configs with 400 and the field paths", async () => {
    db.user.findUnique.mockResolvedValue({
      id: "u1",
      name: "Ibai",
      email: "i@x.com",
      avatarUrl: null,
    });
    const err = await new LiveService(engine)
      .createRoulette("u1", { mode: "text", slots: ["ok", ""] })
      .catch((e: HttpException) => e);
    expect((err as HttpException).getStatus()).toBe(400);
    expect((err as HttpException).getResponse()).toMatchObject({
      error: {
        code: "INVALID_CONFIG",
        details: [expect.objectContaining({ path: "slots[1]" })],
      },
    });
  });

  it("only the owner gets host tokens or closes the roulette", async () => {
    db.user.findUnique.mockResolvedValue({
      id: "u1",
      name: "Ibai",
      email: "i@x.com",
      avatarUrl: null,
    });
    const service = new LiveService(engine);
    const room = await service.createRoulette("u1", TEXT);
    expect(statusOf(() => service.hostToken("intruder", room.roomId))).toBe(
      403,
    );
    expect(statusOf(() => service.close("intruder", room.roomId))).toBe(403);
    expect(service.hostToken("u1", room.roomId).hostToken).toEqual(
      expect.any(String),
    );
    expect(service.close("u1", room.roomId)).toEqual({ closed: true });
    expect(statusOf(() => service.close("u1", room.roomId))).toBe(410);
    expect(statusOf(() => service.close("u1", "missing"))).toBe(404);
  });
});

describe("error mapping", () => {
  it.each([
    ["INVALID_CONFIG", 400],
    ["FORBIDDEN", 403],
    ["ROOM_NOT_FOUND", 404],
    ["ROOM_CLOSED", 410],
    ["HOST_ROOM_LIMIT", 409],
    ["TOKEN_EXPIRED", 401],
    ["INTERNAL_ERROR", 500],
  ] as const)("%s → %i", (code, status) => {
    expect(toHttpError({ code, message: "x" }).getStatus()).toBe(status);
  });
});

describe("token secrets", () => {
  it("uses LIVE_TOKEN_SECRETS (comma-separated, for rotation)", () => {
    expect(
      liveTokenSecrets({ LIVE_TOKEN_SECRETS: "a, b" } as NodeJS.ProcessEnv),
    ).toEqual(["a", "b"]);
  });

  it("derives a dev secret from JWT_SECRET (never the JWT secret itself)", () => {
    const [s] = liveTokenSecrets({ JWT_SECRET: "dev" } as NodeJS.ProcessEnv);
    expect(s).toHaveLength(64);
    expect(s).not.toContain("dev");
  });

  it("requires its own secret in production", () => {
    expect(() =>
      liveTokenSecrets({
        NODE_ENV: "production",
        JWT_SECRET: "x",
      } as NodeJS.ProcessEnv),
    ).toThrow();
  });
});

describe("LiveGateway", () => {
  it("binds the engine to the /live namespace: viewers join with the link, no JWT", async () => {
    const http = createServer();
    const io = new Server(http, { transports: ["websocket"] });
    const gateway = new LiveGateway(engine);
    gateway.afterInit(io.of(LIVE_NAMESPACE));
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    const { port } = http.address() as AddressInfo;
    db.user.findUnique.mockResolvedValue({
      id: "u1",
      name: "Ibai",
      email: "i@x.com",
      avatarUrl: null,
    });
    const room = await new LiveService(engine).createRoulette("u1", TEXT);

    const socket = connect(`http://127.0.0.1:${port}${LIVE_NAMESPACE}`, {
      transports: ["websocket"],
      forceNew: true,
      auth: { token: room.joinToken, name: "Ana" },
    });
    const snapshot = await new Promise<{ host: { displayName: string } }>(
      (resolve, reject) => {
        socket.once(LIVE_WS_EVENTS.SNAPSHOT, resolve);
        socket.once("connect_error", reject);
      },
    );
    expect(snapshot.host.displayName).toBe("Ibai");
    socket.disconnect();
    gateway.onModuleDestroy();
    await new Promise<void>((r) => io.close(() => r()));
  });
});
