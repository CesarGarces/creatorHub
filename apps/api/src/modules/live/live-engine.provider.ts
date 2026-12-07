import { createHash } from "node:crypto";
import { Logger, type Provider } from "@nestjs/common";
import {
  createLiveEngine,
  type LiveDomainEvent,
  type LiveEngine,
} from "@creator-hub/live-engine";
import {
  DOMAIN_EVENT_PUBLISHER,
  type DomainEventPublisher,
} from "@creator-hub/domain-events";

/** DI token of the process-wide live engine (one per API replica). */
export const LIVE_ENGINE = Symbol("LiveEngine");

/**
 * Capability-token secrets (ARCHITECTURE.md §14j). `LIVE_TOKEN_SECRETS`
 * is a comma-separated list: the first signs, all verify (rotation).
 * Without it, a secret derived from JWT_SECRET keeps dev setups working;
 * production must set its own (a leaked JWT secret must not mint links).
 */
export function liveTokenSecrets(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const configured = (env.LIVE_TOKEN_SECRETS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (configured.length > 0) return configured;
  if (env.NODE_ENV === "production") {
    throw new Error(
      "LIVE_TOKEN_SECRETS is required in production (comma-separated; generate one with: openssl rand -hex 32)",
    );
  }
  const base = env.JWT_SECRET || "default-secret";
  return [createHash("sha256").update(`live-engine:${base}`).digest("hex")];
}

export const liveEngineProvider: Provider = {
  provide: LIVE_ENGINE,
  inject: [DOMAIN_EVENT_PUBLISHER],
  useFactory: (publisher: DomainEventPublisher): LiveEngine => {
    const logger = new Logger("LiveEngine");
    return createLiveEngine({
      tokenSecrets: liveTokenSecrets(),
      publicBaseUrl: process.env.FRONTEND_URL || "http://localhost:3000",
      // Same pattern as support (§14i): publishing never breaks the game.
      onDomainEvent: (event: LiveDomainEvent) => {
        publisher
          .publish(event.type, event)
          .catch((err: Error) =>
            logger.warn(
              `Domain event ${event.type} not published: ${err.message}`,
            ),
          );
      },
      logger: {
        warn: (message, meta) => logger.warn(message, meta),
        error: (message, meta) => logger.error(message, meta),
      },
    });
  },
};
