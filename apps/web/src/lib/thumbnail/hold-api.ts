import api, { ApiError } from "@/lib/api";
import type {
  DiscardWorkflowResponse,
  SaveHeldImageResponse,
} from "@creator-hub/shared-types";

/**
 * Client side of the thumbnail generator's temporary "hold": generated
 * variations stay held (not assets) until one is saved; leaving discards
 * the session. Discards requested while the page unloads are remembered
 * and retried on the next visit, in case the browser drops the request.
 */

const BASE = "/tools/thumbnail-generator";
const PENDING_KEY = "ch.thumbnail.pendingHoldDiscards";

/** A new generation-session id (URL-safe, matches the API's pattern). */
export function newWorkflowId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `wf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** "Save asset": promotes a held variation; the rest are discarded. */
export async function saveHeldImage(
  heldImageId: string,
  options: { discardOthers?: boolean } = {},
): Promise<SaveHeldImageResponse> {
  const response = await api.post<{ data: SaveHeldImageResponse }>(
    `${BASE}/holds/${encodeURIComponent(heldImageId)}/save`,
    { discardOthers: options.discardOthers ?? true },
  );
  return response.data;
}

/** Discards every held variation of a session. */
export async function discardWorkflow(workflowId: string): Promise<number> {
  const response = await api.delete<{ data: DiscardWorkflowResponse }>(
    workflowPath(workflowId),
  );
  return response?.data?.discarded ?? 0;
}

/**
 * "Leave anyway" while the page may be unloading: fire-and-forget with
 * `keepalive`, remembered until the server confirms it.
 */
export function discardWorkflowOnLeave(workflowId: string): void {
  const pending = readPending();
  if (!pending.includes(workflowId)) writePending([...pending, workflowId]);
  void api
    .delete(workflowPath(workflowId), { keepalive: true })
    .then(() => unmark(workflowId))
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) unmark(workflowId);
    });
}

/** Retries discards that may not have reached the server. */
export async function flushPendingWorkflowDiscards(): Promise<string[]> {
  const done: string[] = [];
  for (const workflowId of readPending()) {
    try {
      await discardWorkflow(workflowId);
      done.push(workflowId);
    } catch (error) {
      // Gone or invalid: nothing left to retry.
      if (
        error instanceof ApiError &&
        (error.status === 404 || error.status === 400)
      ) {
        done.push(workflowId);
      }
    }
  }
  if (done.length) {
    writePending(readPending().filter((id) => !done.includes(id)));
  }
  return done;
}

export function readPendingWorkflowDiscards(): string[] {
  return readPending();
}

function workflowPath(workflowId: string): string {
  return `${BASE}/workflows/${encodeURIComponent(workflowId)}`;
}

function readPending(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? "[]");
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

function writePending(ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    if (ids.length === 0) window.localStorage.removeItem(PENDING_KEY);
    else window.localStorage.setItem(PENDING_KEY, JSON.stringify(ids));
  } catch {
    // Storage full / disabled: the server-side expiry still cleans up.
  }
}

function unmark(workflowId: string): void {
  writePending(readPending().filter((id) => id !== workflowId));
}
