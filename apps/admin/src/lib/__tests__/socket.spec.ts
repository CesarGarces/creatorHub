import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Fake socket.io client: records how the panel connects. */
const io = vi.hoisted(() => {
  const sockets: Array<{
    url: string;
    options: {
      auth: { token: string };
      autoConnect: boolean;
      transports: string[];
    };
    auth: { token: string };
    handlers: Map<string, () => void>;
    on: ReturnType<typeof vi.fn>;
    removeAllListeners: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
  const create = vi.fn((url: string, options: never) => {
    const handlers = new Map<string, () => void>();
    const socket = {
      url,
      options,
      auth: (options as { auth: { token: string } }).auth,
      handlers,
      on: vi.fn((event: string, fn: () => void) => handlers.set(event, fn)),
      removeAllListeners: vi.fn(),
      disconnect: vi.fn(),
    };
    sockets.push(socket);
    return socket;
  });
  return { sockets, create };
});

vi.mock("socket.io-client", () => ({ io: io.create }));

import { apiOrigin, disconnectAdminSocket, getAdminSocket } from "../socket";

const storage = new Map<string, string>();

beforeEach(() => {
  io.sockets.length = 0;
  io.create.mockClear();
  storage.clear();
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
  });
});

afterEach(() => {
  disconnectAdminSocket();
  vi.unstubAllGlobals();
});

describe("admin socket", () => {
  it("talks to the API's origin (not its REST prefix)", () => {
    expect(apiOrigin("https://api.example.com/api/v1")).toBe(
      "https://api.example.com",
    );
    expect(apiOrigin("http://localhost:3001/api/v1/")).toBe(
      "http://localhost:3001",
    );
  });

  it("needs a signed-in admin", () => {
    expect(getAdminSocket()).toBeNull();
    expect(io.create).not.toHaveBeenCalled();
  });

  it("connects with the admin token, over WebSocket, on demand", () => {
    storage.set("admin_token", "jwt-1");

    const socket = getAdminSocket();

    expect(io.create).toHaveBeenCalledTimes(1);
    expect(io.sockets[0]!.url).toBe("http://localhost:3001");
    expect(io.sockets[0]!.options).toMatchObject({
      auth: { token: "jwt-1" },
      transports: ["websocket"],
      autoConnect: false,
    });
    // Shared by every page of the panel.
    expect(getAdminSocket()).toBe(socket);
    expect(io.create).toHaveBeenCalledTimes(1);
  });

  it("uses a new token after signing in again", () => {
    storage.set("admin_token", "jwt-1");
    const socket = getAdminSocket()!;
    storage.set("admin_token", "jwt-2");
    getAdminSocket();
    expect(socket.auth).toEqual({ token: "jwt-2" });
  });

  it("stops on an auth error and on logout", () => {
    storage.set("admin_token", "jwt-1");
    getAdminSocket();
    const first = io.sockets[0]!;

    first.handlers.get("auth_error")!();
    expect(first.disconnect).toHaveBeenCalled();

    // A fresh connection next time.
    getAdminSocket();
    expect(io.create).toHaveBeenCalledTimes(2);
    disconnectAdminSocket();
    expect(io.sockets[1]!.disconnect).toHaveBeenCalled();
  });
});
