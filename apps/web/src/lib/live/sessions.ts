// Browser-side bookkeeping for live games (ARCHITECTURE.md §14j).
//
// - Host control tokens are capabilities: kept in sessionStorage (this tab
//   only). Another tab asks the API for a fresh one (JWT-checked).
// - The creator's list of live roulettes (no secrets beyond the share link,
//   which is meant to be shared) lives in localStorage for the Games hub.
// - A viewer's session token stays in sessionStorage: a reload keeps the
//   same identity; a new tab is a new viewer.
import { LIVE_NAMESPACE } from "@creator-hub/live-engine/client";

const ROOMS_KEY = "creatorhub:live:rooms";
const hostKey = (roomId: string) => `creatorhub:live:host:${roomId}`;
const viewerKey = (roomId: string) => `creatorhub:live:viewer:${roomId}`;

export interface LiveRoomSummary {
  roomId: string;
  title: string;
  mode: "colors" | "text";
  segmentCount: number;
  shareUrl: string;
  expiresAt: number;
}

/** Socket.IO URL of the `/live` namespace (same origin as the REST API). */
export function liveSocketUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";
  return `${raw.replace(/\/api\/v1\/?$/, "")}${LIVE_NAMESPACE}`;
}

/** Join token from a share link fragment: `#t=<token>`. */
export function joinTokenFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const token = params.get("t");
  return token && token.length <= 1024 ? token : null;
}

function safeStorage(kind: "local" | "session"): Storage | null {
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null; // private mode / disabled storage
  }
}

export function listLiveRooms(now = Date.now()): LiveRoomSummary[] {
  try {
    const raw = safeStorage("local")?.getItem(ROOMS_KEY);
    const rooms = raw ? (JSON.parse(raw) as LiveRoomSummary[]) : [];
    return Array.isArray(rooms) ? rooms.filter((r) => r.expiresAt > now) : [];
  } catch {
    return [];
  }
}

export function rememberLiveRoom(
  room: LiveRoomSummary,
  now = Date.now(),
): void {
  // Expired rooms never take one of the 10 places.
  const rooms = [
    room,
    ...listLiveRooms(now).filter((r) => r.roomId !== room.roomId),
  ]
    .filter((r) => r.expiresAt > now)
    .slice(0, 10);
  safeStorage("local")?.setItem(ROOMS_KEY, JSON.stringify(rooms));
}

export function updateLiveRoom(
  roomId: string,
  patch: Partial<LiveRoomSummary>,
): void {
  const rooms = listLiveRooms().map((r) =>
    r.roomId === roomId ? { ...r, ...patch } : r,
  );
  safeStorage("local")?.setItem(ROOMS_KEY, JSON.stringify(rooms));
}

export function forgetLiveRoom(roomId: string): void {
  const rooms = listLiveRooms().filter((r) => r.roomId !== roomId);
  safeStorage("local")?.setItem(ROOMS_KEY, JSON.stringify(rooms));
  safeStorage("session")?.removeItem(hostKey(roomId));
}

export function saveHostToken(roomId: string, token: string): void {
  safeStorage("session")?.setItem(hostKey(roomId), token);
}

export function loadHostToken(roomId: string): string | null {
  return safeStorage("session")?.getItem(hostKey(roomId)) ?? null;
}

export function saveViewerToken(roomId: string, token: string): void {
  safeStorage("session")?.setItem(viewerKey(roomId), token);
}

export function loadViewerToken(roomId: string): string | null {
  return safeStorage("session")?.getItem(viewerKey(roomId)) ?? null;
}

export function clearViewerToken(roomId: string): void {
  safeStorage("session")?.removeItem(viewerKey(roomId));
}
