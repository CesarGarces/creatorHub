import { Inject, Logger, type OnModuleDestroy } from "@nestjs/common";
import { WebSocketGateway, type OnGatewayInit } from "@nestjs/websockets";
import type { Namespace } from "socket.io";
import {
  attachLiveNamespace,
  LIVE_NAMESPACE,
  type LiveEngine,
  type LiveNamespaceBinding,
} from "@creator-hub/live-engine";
import { CORS_ALLOWED_ORIGINS } from "../../common/cors";
import { LIVE_ENGINE } from "./live-engine.provider";

/**
 * `/live` namespace: viewers have no account, so this gateway does NOT use
 * the JWT handshake of AppGateway. Access is the engine's capability tokens
 * (share link / host token / viewer token), checked in the namespace
 * middleware installed by `attachLiveNamespace`.
 */
@WebSocketGateway({
  namespace: LIVE_NAMESPACE,
  cors: { origin: [...CORS_ALLOWED_ORIGINS], credentials: true },
  transports: ["websocket"],
})
export class LiveGateway implements OnGatewayInit, OnModuleDestroy {
  private readonly logger = new Logger("LiveGateway");
  private binding: LiveNamespaceBinding | null = null;

  constructor(@Inject(LIVE_ENGINE) private readonly engine: LiveEngine) {}

  afterInit(namespace: Namespace) {
    this.binding = attachLiveNamespace(namespace, this.engine, {
      // Behind Render's proxy, like `trust proxy: 1` in main.ts.
      trustProxy: true,
      logger: {
        warn: (message, meta) => this.logger.warn(message, meta),
        error: (message, meta) => this.logger.error(message, meta),
      },
    });
  }

  onModuleDestroy() {
    this.binding?.detach();
    this.engine.dispose();
  }
}
