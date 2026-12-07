import api from "@/lib/api";

/** What POST /live/roulettes returns (see LiveService.createRoulette). */
export interface CreatedRoulette {
  roomId: string;
  shareUrl: string;
  joinToken: string;
  hostToken: string;
  expiresAt: number;
  config: {
    mode: "colors" | "text";
    title: string;
    segments: { id: string; label: string; color: string }[];
    spinDurationMs: number;
  };
}

interface Envelope<T> {
  success: boolean;
  data: T;
}

export async function createRoulette(
  config: unknown,
): Promise<CreatedRoulette> {
  const res = await api.post<Envelope<CreatedRoulette>>("/live/roulettes", {
    config,
  });
  return res.data;
}

export interface HostAccess {
  hostToken: string;
  expiresAt: number;
  shareUrl: string;
  joinToken: string;
}

/** Control rights for this tab (JWT-checked: owner only). */
export async function fetchHostToken(roomId: string): Promise<HostAccess> {
  const res = await api.post<Envelope<HostAccess>>(
    `/live/roulettes/${encodeURIComponent(roomId)}/host-token`,
  );
  return res.data;
}

/** Invite screen info, before the guest types a name (POST /live/peek). */
export interface RoulettePreview {
  roomId: string;
  title: string;
  mode: "colors" | "text";
  segmentCount: number;
  host: { displayName: string; avatarUrl: string | null; online: boolean };
  phase: "IDLE" | "SPINNING" | "RESULT" | "CLOSED";
  viewers: number;
  expiresAt: number;
}

export type PeekResult =
  | { ok: true; preview: RoulettePreview }
  | { ok: false; code: string };

/**
 * Public call (guests have no session): plain fetch, NOT lib/api — that
 * one sends 401s to /login. The token goes in the body, never the URL.
 */
export async function peekRoulette(token: string): Promise<PeekResult> {
  const base =
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";
  try {
    const res = await fetch(`${base}/live/peek`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const body = (await res.json().catch(() => null)) as {
      data?: RoulettePreview;
      error?: { code?: string };
    } | null;
    if (res.ok && body?.data) return { ok: true, preview: body.data };
    return {
      ok: false,
      code:
        body?.error?.code ?? (res.status === 429 ? "RATE_LIMITED" : "generic"),
    };
  } catch {
    return { ok: false, code: "generic" };
  }
}
