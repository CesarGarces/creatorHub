import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  initAuthCreds,
  makeCacheableSignalKeyStore,
  WASocket,
  Browsers,
  type WAVersion,
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import QRCode from "qrcode";
import type { CommunityChannelType } from "@creator-hub/shared-types";
import type {
  ChannelConnector,
  ChannelConnectorEvents,
  ConnectResult,
  NormalizedInboundMessage,
} from "./channel-connector.interface";

export interface WhatsAppCredentials {
  authState?: {
    creds: ReturnType<typeof initAuthCreds>;
    keys: Record<string, Record<string, unknown>>;
  };
}

const baileysLogger = {
  trace: () => {},
  debug: () => {},
  info: (...args: unknown[]) => console.log("[Baileys]", ...args),
  warn: (...args: unknown[]) => console.warn("[Baileys] WARN", ...args),
  error: (...args: unknown[]) => console.error("[Baileys] ERROR", ...args),
  child: () => baileysLogger,
  level: "info",
};

type AuthState = {
  creds: ReturnType<typeof initAuthCreds>;
  keys: Record<string, Record<string, unknown>>;
};

/**
 * WhatsApp connector based on Baileys (WhatsApp Web multi-device protocol).
 *
 * First connection requires QR-code pairing (like WhatsApp Web).
 * Subsequent connections restore the session from stored credentials.
 *
 * After pairing, WhatsApp forces a stream restart (error 515).
 * The connector handles this by reconnecting with the saved credentials.
 */
const INITIAL_RECONNECT_DELAY = 3_000;
const MAX_RECONNECT_DELAY = 300_000; // 5 minutes

export class WhatsAppConnector implements ChannelConnector {
  readonly type: CommunityChannelType = "WHATSAPP";

  private sock: WASocket | null = null;
  private _connected = false;
  private _events: ChannelConnectorEvents | null = null;
  private _onSessionUpdate:
    | ((state: WhatsAppCredentials) => Promise<void>)
    | null = null;
  private _destroyed = false;
  private _authState: AuthState | null = null;
  private _reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private _reconnectAttempts = 0;
  private _keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  /**
   * WhatsApp Web protocol version sent during the handshake. WhatsApp rejects
   * stale versions with 405 "Connection Failure" before any QR is emitted, so
   * we resolve the current one at connect time instead of relying on the
   * version bundled with Baileys.
   */
  private _waVersion: WAVersion | null = null;

  setSessionUpdater(updater: (state: WhatsAppCredentials) => Promise<void>) {
    this._onSessionUpdate = updater;
  }

  async connect(
    credentials: unknown,
    events: ChannelConnectorEvents,
  ): Promise<ConnectResult> {
    await this.disconnect();
    this._destroyed = false;
    this._events = events;
    this._reconnectAttempts = 0;

    // Refresh the protocol version on every fresh connect; reconnects within
    // this session reuse the cached value.
    this._waVersion = null;
    await this.resolveWaVersion();

    const creds = credentials as WhatsAppCredentials;
    const authState = this.buildAuthState(creds);
    this._authState = authState;

    // ── Attempt 1: fresh socket (may need QR pairing) ──────────
    const sock = this.createSocket(authState);
    this.sock = sock;

    this.attachEventHandlers(sock, events, authState);

    const outcome = await this.awaitOutcome(sock, 90_000);

    if (outcome === "connected") {
      return { externalIdentity: sock.user!.id.replace(/:.*@/, "@") };
    }

    if (outcome === "paired") {
      // ── Attempt 2: reconnect after pairing (515 restart) ────
      console.log(
        "[WhatsAppConnector] Pairing succeeded, reconnecting with saved credentials…",
      );

      for (let attempt = 2; attempt <= 3; attempt++) {
        const sock2 = this.createSocket(authState);
        this.sock = sock2;
        this.attachEventHandlers(sock2, events, authState);

        const timeoutMs = attempt === 2 ? 60_000 : 30_000;
        console.log(
          `[WhatsAppConnector] Attempt ${attempt}: waiting for connection (timeout ${timeoutMs / 1000}s)…`,
        );
        const outcome2 = await this.awaitOutcome(sock2, timeoutMs);

        if (outcome2 === "connected") {
          return { externalIdentity: sock2.user!.id.replace(/:.*@/, "@") };
        }

        console.log(
          `[WhatsAppConnector] Attempt ${attempt} failed: ${outcome2}`,
        );
      }

      throw new Error("WhatsApp reconnection after pairing failed — try again");
    }

    throw new Error(outcome);
  }

  private startKeepalive(sock: WASocket): void {
    this.stopKeepalive();
    this._keepaliveTimer = setInterval(() => {
      try {
        const ws = (
          sock as unknown as { ws: { readyState?: number; ping?: () => void } }
        ).ws;
        if (ws?.readyState === 1 && typeof ws.ping === "function") {
          ws.ping();
          console.log("[WhatsAppConnector] keepalive ping sent");
        }
      } catch {
        // ignore — socket may be closing
      }
    }, 30_000);
  }

  private stopKeepalive(): void {
    if (this._keepaliveTimer) {
      clearInterval(this._keepaliveTimer);
      this._keepaliveTimer = null;
    }
  }

  async disconnect(): Promise<void> {
    this.stopKeepalive();
    this._destroyed = true;
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {}
    }
    this.sock = null;
    this._connected = false;
    this._events = null;
    this._authState = null;
  }

  async sendMessage(externalUserId: string, text: string): Promise<void> {
    if (!this.sock || !this._connected) {
      throw new Error("WhatsApp connector is not connected");
    }
    for (const chunk of splitMessage(text, 4096)) {
      await this.sock.sendMessage(externalUserId, { text: chunk });
    }
  }

  isConnected(): boolean {
    return this._connected;
  }

  // ─── Socket factory ───────────────────────────────────────────

  /**
   * Resolve the WhatsApp Web version to advertise during the handshake.
   *
   * Order: live web.whatsapp.com revision (what Meta currently expects) →
   * Baileys' version published on GitHub → a recent pinned fallback. Without
   * this, the version bundled with Baileys goes stale and WhatsApp closes the
   * socket with 405 before generating a QR code.
   *
   * Both helpers resolve to `{ version, isLatest: false }` when the remote
   * lookup fails (instead of throwing), so we must require `isLatest === true`
   * or we would silently keep using the very stale bundled version.
   */
  private async resolveWaVersion(): Promise<WAVersion> {
    const sources: Array<{
      name: string;
      fetch: () => Promise<{
        version: WAVersion;
        isLatest: boolean;
        error?: unknown;
      }>;
    }> = [
      { name: "web.whatsapp.com", fetch: () => fetchLatestWaWebVersion() },
      { name: "baileys", fetch: () => fetchLatestBaileysVersion() },
    ];

    for (const source of sources) {
      try {
        const { version, isLatest, error } = await source.fetch();
        if (
          isLatest &&
          !error &&
          Array.isArray(version) &&
          version.length === 3
        ) {
          console.log(
            `[WhatsAppConnector] Using WhatsApp Web version ${version.join(".")} (${source.name})`,
          );
          this._waVersion = version;
          return version;
        }
        console.warn(
          `[WhatsAppConnector] ${source.name} did not return a current WhatsApp Web version; trying next source`,
        );
      } catch (error) {
        console.warn(
          `[WhatsAppConnector] Could not fetch WhatsApp Web version from ${source.name}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    // Last resort: a version known to be accepted by WhatsApp. Keep it in sync
    // with the value WhatsApp Web serves; the remote lookups above normally
    // take precedence.
    const pinned: WAVersion = [2, 3000, 1057002372];
    console.warn(
      `[WhatsAppConnector] No live version available; using pinned WhatsApp Web version ${pinned.join(".")}`,
    );
    this._waVersion = pinned;
    return pinned;
  }

  private createSocket(authState: AuthState): WASocket {
    return makeWASocket({
      ...(this._waVersion ? { version: this._waVersion } : {}),
      auth: {
        creds: authState.creds,
        keys: makeCacheableSignalKeyStore(
          {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            get: async (type: any, ids: string[]) => {
              const result: Record<string, any> = {};
              for (const id of ids) {
                const val = authState.keys[type]?.[id];
                if (val !== undefined) result[id] = val;
              }
              return result;
            },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            set: async (data: any) => {
              for (const type in data) {
                if (!authState.keys[type]) authState.keys[type] = {};
                for (const id in data[type]) {
                  const value = data[type][id];
                  if (value === undefined || value === null) {
                    delete authState.keys[type][id];
                  } else {
                    authState.keys[type][id] = value;
                  }
                }
              }
            },
          },
          baileysLogger as never,
        ),
      },
      browser: Browsers.ubuntu("Chrome"),
      printQRInTerminal: false,
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
      qrTimeout: 60_000,
      logger: baileysLogger as never,
    });
  }

  // ─── Attach Baileys event listeners ──────────────────────────

  private attachEventHandlers(
    sock: WASocket,
    events: ChannelConnectorEvents,
    authState: AuthState,
  ): void {
    sock.ev.on("connection.update", (update) => {
      const { connection, lastDisconnect } = update;

      if (update.qr) {
        void this.emitQrCode(update.qr);
      }

      if (connection === "close") {
        const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;

        // Error 515 = stream restart after pairing — expected, handled
        // by the reconnect logic in connect(), so we skip it here.
        if (statusCode === 515) {
          console.log(
            "[WhatsAppConnector] 515 stream restart on active socket, ignoring",
          );
          return;
        }

        if (statusCode === DisconnectReason.loggedOut) {
          this._connected = false;
          this.stopKeepalive();
          void events.onStatusChange({
            status: "REQUIRES_RESCAN",
            error: "Session expired — scan QR again",
          });
        } else if (statusCode === DisconnectReason.connectionReplaced) {
          this._connected = false;
          this.stopKeepalive();
          this._destroyed = true; // prevent auto-reconnect
          void events.onStatusChange({
            status: "REQUIRES_RESCAN",
            error:
              "Session replaced by another device (e.g. WhatsApp Web opened) — scan QR again",
          });
        } else {
          const reasonText =
            statusCode !== undefined ? String(statusCode) : "unknown reason";
          this._connected = false;
          this.stopKeepalive();
          this._destroyed = false; // allow auto-reconnect on transient errors
          console.log(
            `[WhatsAppConnector] Connection closed (${reasonText}), scheduling reconnect…`,
          );
          void events.onStatusChange({
            status: "DISCONNECTED",
            error: `Connection closed (${reasonText}), reconnecting…`,
          });
          this.scheduleReconnect(events);
        }
      }

      if (connection === "open" && sock.user?.id) {
        this._connected = true;
        this._reconnectAttempts = 0;
        this.startKeepalive(sock);
        const phone = sock.user.id.replace(/:.*@/, "@");
        void events.onStatusChange({
          status: "CONNECTED",
          externalIdentity: phone,
        });
      }
    });

    sock.ev.on("creds.update", () => {
      void this.persistSession(authState);
    });

    sock.ev.on("messages.upsert", (msg) => {
      console.log(
        "[WhatsAppConnector] messages.upsert type=%s count=%d",
        msg.type,
        msg.messages.length,
      );
      if (msg.type !== "notify") return;
      const myJid = sock.user?.id?.replace(/:.*@/, "@");
      for (const message of msg.messages) {
        const remoteJid = message.key.remoteJid;
        if (!remoteJid) continue;
        if (remoteJid === "status@broadcast") continue;
        if (message.key.fromMe) continue;
        if (myJid && remoteJid === myJid) continue;

        const isWhatsApp =
          remoteJid.endsWith("@s.whatsapp.net") || remoteJid.endsWith("@lid");
        if (!isWhatsApp) {
          console.log(
            "[WhatsAppConnector] Skipping non-WhatsApp JID: %s",
            remoteJid,
          );
          continue;
        }

        const text =
          message.message?.conversation ||
          message.message?.extendedTextMessage?.text;
        if (!text || !text.trim()) {
          console.log(
            "[WhatsAppConnector] Ignoring non-text message from %s",
            remoteJid,
          );
          continue;
        }

        const normalized: NormalizedInboundMessage = {
          externalMessageId: message.key.id || `${Date.now()}`,
          externalUserId: remoteJid,
          username: remoteJid.replace(/@(s\.whatsapp\.net|lid)$/, ""),
          displayName: message.pushName || "",
          text: text.trim(),
          receivedAt: message.messageTimestamp
            ? Number(message.messageTimestamp) * 1000
            : Date.now(),
        };
        console.log(
          "[WhatsAppConnector] Emitting message from %s: %s",
          remoteJid,
          text.trim().slice(0, 60),
        );
        void events.onMessage(normalized);
      }
    });
  }

  // ─── Wait for outcome: "connected" | "paired" | error msg ────

  private awaitOutcome(
    sock: WASocket,
    timeoutMs: number,
  ): Promise<"connected" | "paired" | string> {
    return new Promise<"connected" | "paired" | string>((resolve) => {
      let settled = false;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve("WhatsApp connection timed out — QR was not scanned in time");
        }
      }, timeoutMs);

      const handler = (update: {
        connection?: string;
        qr?: string;
        isNewLogin?: boolean;
        lastDisconnect?: { error?: Error };
      }) => {
        if (settled) return;

        if (update.isNewLogin) {
          // Pairing succeeded — credentials saved via creds.update.
          settled = true;
          clearTimeout(timeout);
          sock.ev.off("connection.update", handler);
          resolve("paired");
          return;
        }

        if (update.connection === "open" && sock.user?.id) {
          settled = true;
          clearTimeout(timeout);
          sock.ev.off("connection.update", handler);
          resolve("connected");
          return;
        }

        if (update.connection === "close") {
          const statusCode = (update.lastDisconnect?.error as Boom)?.output
            ?.statusCode;

          if (statusCode === 515) {
            // 515 after pairing is expected — will be handled by caller
            console.log(
              "[WhatsAppConnector] awaitOutcome: 515 received, waiting for auto-reconnect…",
            );
            return;
          }

          settled = true;
          clearTimeout(timeout);
          sock.ev.off("connection.update", handler);
          const reason =
            update.lastDisconnect?.error?.message || "unknown reason";
          resolve(`Connection closed: ${reason}`);
        }
      };

      sock.ev.on("connection.update", handler);
    });
  }

  // ─── Private helpers ─────────────────────────────────────────

  private scheduleReconnect(events: ChannelConnectorEvents): void {
    if (this._reconnectTimer || this._destroyed || !this._authState) return;

    const delay = Math.min(
      INITIAL_RECONNECT_DELAY * Math.pow(2, this._reconnectAttempts),
      MAX_RECONNECT_DELAY,
    );
    this._reconnectAttempts++;

    console.log(
      `[WhatsAppConnector] Will reconnect in ${delay / 1000}s (attempt ${this._reconnectAttempts})`,
    );

    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      void this.attemptReconnect(events);
    }, delay);
  }

  private async attemptReconnect(
    events: ChannelConnectorEvents,
  ): Promise<void> {
    if (this._destroyed || !this._authState) return;

    console.log("[WhatsAppConnector] Attempting reconnect…");
    const authState = this._authState;

    try {
      const sock = this.createSocket(authState);
      this.sock = sock;
      this.attachEventHandlers(sock, events, authState);

      const outcome = await this.awaitOutcome(sock, 30_000);
      if (outcome === "connected") {
        console.log("[WhatsAppConnector] Reconnected successfully ✓");
        this._reconnectAttempts = 0;
        return;
      }

      console.log(`[WhatsAppConnector] Reconnect attempt failed: ${outcome}`);
      this.scheduleReconnect(events);
    } catch (error) {
      console.error(
        "[WhatsAppConnector] Reconnect error:",
        error instanceof Error ? error.message : error,
      );
      this.scheduleReconnect(events);
    }
  }

  private buildAuthState(creds: WhatsAppCredentials): AuthState {
    if (creds?.authState) {
      const sanitizedKeys = this.sanitizeKeys(creds.authState.keys);
      return {
        creds: creds.authState.creds as ReturnType<typeof initAuthCreds>,
        keys: sanitizedKeys,
      };
    }
    return {
      creds: initAuthCreds(),
      keys: {} as Record<string, Record<string, unknown>>,
    };
  }

  private sanitizeKeys(
    keys: Record<string, Record<string, unknown>>,
  ): Record<string, Record<string, unknown>> {
    const clean: Record<string, Record<string, unknown>> = {};
    for (const type in keys) {
      if (!keys[type] || typeof keys[type] !== "object") continue;
      clean[type] = {};
      for (const id in keys[type]) {
        const val = keys[type][id];
        if (val === undefined || val === null) continue;
        if (typeof val === "number" && Number.isNaN(val)) {
          console.warn(
            `[WhatsAppConnector] Removing NaN key: type=${type} id=${id}`,
          );
          continue;
        }
        clean[type][id] = val;
      }
    }
    return clean;
  }

  private async persistSession(authState: AuthState): Promise<void> {
    if (!this._onSessionUpdate) return;
    try {
      await this._onSessionUpdate({
        authState: {
          creds: this.deepSanitize(authState.creds) as AuthState["creds"],
          keys: this.sanitizeKeys(authState.keys),
        },
      });
    } catch (error) {
      console.error(
        "Failed to persist WhatsApp session:",
        error instanceof Error ? error.message : error,
      );
    }
  }

  private deepSanitize(obj: unknown): unknown {
    if (obj === null || obj === undefined) return obj;
    if (typeof obj === "number" && Number.isNaN(obj)) return 0;
    if (typeof obj === "number" && !Number.isFinite(obj)) return 0;
    if (ArrayBuffer.isView(obj)) return obj;
    if (Array.isArray(obj)) return obj.map((v) => this.deepSanitize(v));
    if (typeof obj === "object") {
      const result: Record<string, unknown> = {};
      for (const key of Object.keys(obj as Record<string, unknown>)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const val = (obj as any)[key];
        if (val === undefined || val === null) continue;
        if (typeof val === "number" && Number.isNaN(val)) {
          result[key] = 0;
        } else if (ArrayBuffer.isView(val)) {
          result[key] = val;
        } else if (typeof val === "object") {
          result[key] = this.deepSanitize(val);
        } else {
          result[key] = val;
        }
      }
      return result;
    }
    return obj;
  }

  private async emitQrCode(qr: string): Promise<void> {
    if (!this._events?.onQrCode) return;
    try {
      const dataUrl = await QRCode.toDataURL(qr, {
        width: 256,
        margin: 2,
        color: { dark: "#000000", light: "#ffffff" },
      });
      void this._events.onQrCode(dataUrl);
    } catch (error) {
      console.error(
        "Failed to generate QR code:",
        error instanceof Error ? error.message : error,
      );
    }
  }
}

function splitMessage(text: string, maxLength: number): string[] {
  if (text.length <= maxLength) return [text];
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += maxLength) {
    chunks.push(text.slice(i, i + maxLength));
  }
  return chunks;
}
