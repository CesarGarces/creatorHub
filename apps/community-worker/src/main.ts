import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { Logger } from "@nestjs/common";
import { describeRedisTarget } from "@creator-hub/shared-utils";
import { WorkerModule } from "./worker.module";

async function bootstrap() {
  const logger = new Logger("CommunityWorker");

  process.env.ENABLE_MODEL_SYNC = process.env.ENABLE_MODEL_SYNC ?? "false";

  // If this does not match the API's logged target, CONNECT commands and QR
  // events never cross between the two services.
  logger.log(`Redis target: ${describeRedisTarget()}`);

  const app = await NestFactory.create(WorkerModule, {
    logger: ["log", "warn", "error", "debug"],
  });

  app.enableShutdownHooks();

  // This service has no browser clients. Leaving CORS open would only widen
  // the attack surface of the internal HTTP port.
  app.getHttpAdapter().getInstance().disable("x-powered-by");

  // Unauthenticated, dependency-free liveness probe used by the platform to
  // detect that the process is listening. It exposes no internal details.
  app.getHttpAdapter().get("/", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ status: "ok" });
  });

  const port = process.env.PORT || 8080;
  await app.listen(port);

  logger.log(
    `Community worker started on port ${port} — channel connectors and queue processors are live`,
  );
}

void bootstrap();
