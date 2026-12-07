import { Module } from "@nestjs/common";
import { DomainEventsModule } from "@creator-hub/domain-events";
import { LiveController, LivePublicController } from "./live.controller";
import { LiveGateway } from "./live.gateway";
import { LiveService } from "./live.service";
import { liveEngineProvider } from "./live-engine.provider";

/**
 * Live games (ARCHITECTURE.md §14j) — first game: Live Roulette.
 * REST for the creator, `/live` Socket.IO namespace for everyone watching.
 */
@Module({
  imports: [DomainEventsModule],
  controllers: [LiveController, LivePublicController],
  providers: [liveEngineProvider, LiveService, LiveGateway],
})
export class LiveModule {}
