import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import {
  DOMAIN_EVENT_SUBSCRIBER,
  type DomainEventSubscriber,
} from "@creator-hub/domain-events";
import {
  SUPPORT_MESSAGE_CREATED_EVENT,
  SUPPORT_TICKET_CREATED_EVENT,
  SUPPORT_TICKET_UPDATED_EVENT,
  SUPPORT_WS_EVENTS,
  isSupportCategory,
  type SupportMessageCreatedEvent,
  type SupportTicketCreatedEvent,
  type SupportTicketUpdatedEvent,
} from "@creator-hub/shared-types";
import { AppGateway } from "../websocket/websocket.gateway";
import { SupportAdminNotifierService } from "./support-admin-notifier.service";

export const SUPPORT_CHANNELS = [
  SUPPORT_TICKET_CREATED_EVENT,
  SUPPORT_MESSAGE_CREATED_EVENT,
  SUPPORT_TICKET_UPDATED_EVENT,
] as const;

/**
 * Bridges support domain events (Redis pub/sub) to the browsers over
 * Socket.IO and emails the admins about new requests — the same pattern as
 * CommunityBotListenerService (WS) and CreditEmailListenerService (email).
 *
 * This is the ONLY subscriber of the support channels: RedisEventSubscriber
 * keeps one handler per channel (a second subscribe would replace this one),
 * so the WebSocket push and the email are dispatched from here.
 *
 * It runs on every API replica: each one pushes to the sockets connected to
 * it, and SupportAdminNotifierService makes sure only one of them emails.
 */
@Injectable()
export class SupportListenerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SupportListenerService.name);

  constructor(
    @Inject(DOMAIN_EVENT_SUBSCRIBER)
    private readonly eventSubscriber: DomainEventSubscriber,
    private readonly gateway: AppGateway,
    private readonly notifier: SupportAdminNotifierService,
  ) {}

  async onModuleInit() {
    await this.eventSubscriber.subscribe<SupportTicketCreatedEvent>(
      SUPPORT_TICKET_CREATED_EVENT,
      (event) => this.handleTicketCreated(event),
    );
    await this.eventSubscriber.subscribe<SupportMessageCreatedEvent>(
      SUPPORT_MESSAGE_CREATED_EVENT,
      (event) => this.handleMessageCreated(event),
    );
    await this.eventSubscriber.subscribe<SupportTicketUpdatedEvent>(
      SUPPORT_TICKET_UPDATED_EVENT,
      (event) => this.handleTicketUpdated(event),
    );
    this.logger.log("Subscribed to support events");
  }

  async onModuleDestroy() {
    for (const channel of SUPPORT_CHANNELS) {
      await this.eventSubscriber.unsubscribe(channel);
    }
  }

  // The Redis subscriber does not await handlers: nothing may escape.

  async handleTicketCreated(event: SupportTicketCreatedEvent): Promise<void> {
    if (
      !event?.ticketId ||
      !event.userId ||
      !isSupportCategory(event.category)
    ) {
      this.logger.warn("Ignoring malformed support.ticket.created event");
      return;
    }
    this.push(() =>
      this.gateway.emitToAdmins(SUPPORT_WS_EVENTS.ticketCreated, event),
    );
    try {
      const outcome = await this.notifier.notifyAdmins(event);
      this.logger.log(
        `Support request ${event.ticketId}: admin email ${outcome.status}`,
      );
    } catch (error) {
      this.logger.error("Failed to email admins about a support request", {
        ticketId: event.ticketId,
        error: (error as Error).message,
      });
    }
  }

  handleMessageCreated(event: SupportMessageCreatedEvent): void {
    if (!event?.ticketId || !event.userId || !event.message?.id) {
      this.logger.warn("Ignoring malformed support.message.created event");
      return;
    }
    this.push(() =>
      this.gateway.emitToUserAndAdmins(
        event.userId,
        SUPPORT_WS_EVENTS.message,
        event,
      ),
    );
  }

  handleTicketUpdated(event: SupportTicketUpdatedEvent): void {
    if (!event?.ticketId || !event.userId || !event.status) {
      this.logger.warn("Ignoring malformed support.ticket.updated event");
      return;
    }
    this.push(() =>
      this.gateway.emitToUserAndAdmins(
        event.userId,
        SUPPORT_WS_EVENTS.ticketUpdated,
        event,
      ),
    );
  }

  private push(emit: () => void) {
    try {
      emit();
    } catch (error) {
      this.logger.error("Failed to push a support event over WebSocket", {
        error: (error as Error).message,
      });
    }
  }
}
