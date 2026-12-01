import { Module } from "@nestjs/common";
import { DomainEventsModule } from "@creator-hub/domain-events";
import { EmailModule } from "@creator-hub/email";
import { WebsocketModule } from "../websocket/websocket.module";
import { SupportController } from "./support.controller";
import { AdminSupportController } from "./admin-support.controller";
import { SupportService } from "./support.service";
import { SupportListenerService } from "./support-listener.service";
import { SupportAdminNotifierService } from "./support-admin-notifier.service";

/**
 * Support chat (ARCHITECTURE.md §14i): users open a request in a category
 * and chat with the admins; admins work a queue in the admin panel.
 */
@Module({
  imports: [DomainEventsModule, EmailModule, WebsocketModule],
  controllers: [SupportController, AdminSupportController],
  providers: [
    SupportService,
    SupportListenerService,
    SupportAdminNotifierService,
  ],
  exports: [SupportService],
})
export class SupportModule {}
