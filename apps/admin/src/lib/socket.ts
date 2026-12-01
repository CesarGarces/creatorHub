import { io, type Socket } from "socket.io-client";

/**
 * The admin panel's Socket.IO connection to the API (same gateway as the
 * web app). The API puts admin sockets in its admins room, so the panel
 * receives queue-wide events such as `support:ticket_created`.
 */
let socket: Socket | null = null;

/** API origin without the REST prefix: http://localhost:3001/api/v1 → http://localhost:3001 */
export function apiOrigin(
  apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1",
): string {
  return apiUrl.replace(/\/api\/v1\/?$/, "");
}

/** The shared socket (not connected yet), or null without a session. */
export function getAdminSocket(): Socket | null {
  if (typeof window === "undefined") return null;
  const token = localStorage.getItem("admin_token");
  if (!token) return null;

  if (socket) {
    // Signed in again with a new token: use it on the next (re)connect.
    socket.auth = { token };
    return socket;
  }

  socket = io(apiOrigin(), {
    auth: { token },
    transports: ["websocket"],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    autoConnect: false,
  });
  // Invalid/expired token: stop retrying. The REST client's 401 handling
  // sends the admin back to the login page.
  socket.on("auth_error", () => disconnectAdminSocket());
  return socket;
}

export function disconnectAdminSocket(): void {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
}
