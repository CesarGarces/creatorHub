import type { BrowserContext, WebSocketRoute } from "@playwright/test";

/**
 * A Socket.IO server stand-in that can push events to the app, for the
 * specs of live features (support chat). Register it AFTER `mockApi` — the
 * last matching WebSocket route wins — so it replaces the silent handshake
 * mock there. Speaks just enough Engine.IO v4 / Socket.IO v5: open, connect
 * to the main namespace, ping/pong, and `42["event", payload]` frames.
 */
export async function liveSocket(context: BrowserContext, appOrigin: string) {
  const appHost = new URL(appOrigin).host;
  const sockets: WebSocketRoute[] = [];
  const ready = new Set<WebSocketRoute>();

  await context.routeWebSocket(
    (url) => url.host !== appHost && url.pathname.startsWith("/socket.io"),
    (ws) => {
      sockets.push(ws);
      ws.send(
        '0{"sid":"live","upgrades":[],"pingInterval":25000,"pingTimeout":20000}',
      );
      ws.onMessage((message) => {
        const packet = message.toString();
        if (packet.startsWith("40")) {
          ws.send('40{"sid":"live"}');
          ready.add(ws);
        } else if (packet === "2") ws.send("3");
      });
      ws.onClose(() => ready.delete(ws));
    },
  );

  return {
    /** The app joined the main namespace (it will receive events). */
    isConnected: () => ready.size > 0,
    /** Pushes an event to every connected page, like the API's gateway. */
    emit(event: string, payload: unknown) {
      const frame = `42${JSON.stringify([event, payload])}`;
      for (const ws of ready) ws.send(frame);
    },
  };
}
