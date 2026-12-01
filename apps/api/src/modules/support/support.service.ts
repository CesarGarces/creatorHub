import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { prisma, Prisma } from "@creator-hub/database";
import {
  DOMAIN_EVENT_PUBLISHER,
  type DomainEventPublisher,
} from "@creator-hub/domain-events";
import {
  ACTIVE_SUPPORT_TICKET_STATUSES,
  MAX_ACTIVE_SUPPORT_TICKETS,
  SUPPORT_MESSAGE_CREATED_EVENT,
  SUPPORT_TICKET_CREATED_EVENT,
  SUPPORT_TICKET_UPDATED_EVENT,
  formatSupportTicketId,
  supportMessagePreview,
  type AdminSupportTicketDetail,
  type AdminSupportTicketSummary,
  type SupportCategory,
  type SupportMessageCreatedEvent,
  type SupportMessageView,
  type SupportSenderRole,
  type SupportQueuePage,
  type SupportTicketCreatedEvent,
  type SupportTicketDetail,
  type SupportTicketStatus,
  type SupportTicketSummary,
  type SupportTicketUpdatedEvent,
} from "@creator-hub/shared-types";
import type { SupportQueueFilter } from "./dto/support.dto";

// ─── Prisma shapes ────────────────────────────────────────────

const personSelect = { id: true, name: true, email: true } as const;

const supportUserSelect = { ...personSelect, plan: true } as const;

const messageInclude = {
  sender: { select: { name: true } },
} satisfies Prisma.SupportMessageInclude;

type MessageRow = Prisma.SupportMessageGetPayload<{
  include: typeof messageInclude;
}>;

const summaryInclude = {
  messages: { orderBy: { createdAt: "desc" }, take: 1 },
  _count: { select: { messages: true } },
} satisfies Prisma.SupportTicketInclude;

const adminSummaryInclude = {
  ...summaryInclude,
  user: { select: supportUserSelect },
  assignedAdmin: { select: personSelect },
} satisfies Prisma.SupportTicketInclude;

type SummaryRow = Prisma.SupportTicketGetPayload<{
  include: typeof summaryInclude;
}>;
type AdminSummaryRow = Prisma.SupportTicketGetPayload<{
  include: typeof adminSummaryInclude;
}>;

const iso = (date: Date) => date.toISOString();

/**
 * Support chat between users and the admins (Support module in the web
 * app, Support queue in the admin panel).
 *
 * Writes go to the database first; then a domain event is published over
 * Redis (§7). SupportListenerService — on every API replica — turns it into
 * Socket.IO messages for the user and the admins, and emails the admins
 * about new requests. A Redis outage never fails the request: the chat is
 * saved and the apps still load it over REST.
 */
@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    @Inject(DOMAIN_EVENT_PUBLISHER)
    private readonly eventPublisher: DomainEventPublisher,
  ) {}

  // ─── User side ──────────────────────────────────────────────

  /** The user picked a category and sent their first message. */
  async createTicket(
    userId: string,
    input: { category: SupportCategory; message: string },
  ): Promise<SupportTicketDetail> {
    const content = input.message.trim();

    // Soft cap (a race can let one extra through — harmless): every new
    // request emails all admins, so one account can't flood them.
    const active = await prisma.supportTicket.count({
      where: { userId, status: { in: [...ACTIVE_SUPPORT_TICKET_STATUSES] } },
    });
    if (active >= MAX_ACTIVE_SUPPORT_TICKETS) {
      throw new ConflictException(
        `You already have ${MAX_ACTIVE_SUPPORT_TICKETS} open support requests. Please continue in one of them.`,
      );
    }

    const ticket = await prisma.supportTicket.create({
      data: {
        userId,
        category: input.category,
        messages: {
          create: { senderId: userId, senderRole: "USER", content },
        },
      },
      include: {
        messages: { include: messageInclude },
        user: { select: personSelect },
      },
    });

    const event: SupportTicketCreatedEvent = {
      ticketId: ticket.id,
      number: ticket.number,
      category: ticket.category,
      userId,
      userName: ticket.user.name,
      userEmail: ticket.user.email,
      preview: supportMessagePreview(content),
      createdAt: iso(ticket.createdAt),
    };
    await this.publish(SUPPORT_TICKET_CREATED_EVENT, event);

    this.logger.log(
      `Support request ${formatSupportTicketId(ticket.number)} (${ticket.category}) opened by ${userId}`,
    );

    return {
      ...this.toSummary({
        ...ticket,
        _count: { messages: ticket.messages.length },
      }),
      messages: ticket.messages.map((m) => this.toMessageView(m)),
    };
  }

  /** The user's requests, most recent conversation first. */
  async listUserTickets(userId: string): Promise<SupportTicketSummary[]> {
    const tickets = await prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { lastMessageAt: "desc" },
      take: 50,
      include: summaryInclude,
    });
    return tickets.map((t) => this.toSummary(t));
  }

  async getUserTicket(
    userId: string,
    ticketId: string,
  ): Promise<SupportTicketDetail> {
    const ticket = await prisma.supportTicket.findFirst({
      // Scoped to the owner: another user's id is simply "not found".
      where: { id: ticketId, userId },
      include: {
        ...summaryInclude,
        messages: { orderBy: { createdAt: "asc" }, include: messageInclude },
      },
    });
    if (!ticket) throw new NotFoundException("Support request not found");

    return {
      ...this.toSummary({
        ...ticket,
        messages: ticket.messages.slice(-1),
      }),
      messages: ticket.messages.map((m) => this.toMessageView(m)),
    };
  }

  async addUserMessage(
    userId: string,
    ticketId: string,
    content: string,
  ): Promise<SupportMessageView> {
    const ticket = await prisma.supportTicket.findFirst({
      where: { id: ticketId, userId },
      select: { id: true, status: true },
    });
    if (!ticket) throw new NotFoundException("Support request not found");
    if (ticket.status === "CLOSED") {
      throw new ConflictException(
        "This support request is closed. Start a new one to keep chatting.",
      );
    }

    return this.appendMessage(ticketId, {
      senderId: userId,
      senderRole: "USER",
      content,
    });
  }

  // ─── Admin side ─────────────────────────────────────────────

  /**
   * The queue. Active requests come oldest first (first in, first
   * answered); closed and "all" show the most recent conversations first.
   */
  async listQueue(options: {
    status?: SupportQueueFilter;
    category?: SupportCategory;
    page?: number;
    limit?: number;
  }): Promise<SupportQueuePage> {
    const filter = options.status ?? "active";
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 20));

    const where: Prisma.SupportTicketWhereInput = {
      ...(options.category ? { category: options.category } : {}),
      ...(filter === "active"
        ? { status: { in: [...ACTIVE_SUPPORT_TICKET_STATUSES] } }
        : filter === "all"
          ? {}
          : { status: filter }),
    };
    const orderBy: Prisma.SupportTicketOrderByWithRelationInput =
      filter === "active" || filter === "OPEN" || filter === "IN_PROGRESS"
        ? { createdAt: "asc" }
        : { lastMessageAt: "desc" };

    const [total, tickets, grouped] = await prisma.$transaction([
      prisma.supportTicket.count({ where }),
      prisma.supportTicket.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: adminSummaryInclude,
      }),
      prisma.supportTicket.groupBy({
        by: ["status"],
        ...(options.category ? { where: { category: options.category } } : {}),
        orderBy: { status: "asc" },
        _count: { _all: true },
      }),
    ]);

    const counts: Record<SupportTicketStatus, number> = {
      OPEN: 0,
      IN_PROGRESS: 0,
      CLOSED: 0,
    };
    for (const row of grouped) {
      const count = row._count;
      counts[row.status] =
        typeof count === "object" && count ? (count._all ?? 0) : 0;
    }

    return {
      data: tickets.map((t) => this.toAdminSummary(t)),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      counts,
    };
  }

  async getTicketForAdmin(ticketId: string): Promise<AdminSupportTicketDetail> {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        ...adminSummaryInclude,
        messages: { orderBy: { createdAt: "asc" }, include: messageInclude },
      },
    });
    if (!ticket) throw new NotFoundException("Support request not found");

    return {
      ...this.toAdminSummary({
        ...ticket,
        messages: ticket.messages.slice(-1),
      }),
      messages: ticket.messages.map((m) => this.toMessageView(m)),
    };
  }

  /**
   * An admin answers. The first answer takes the request out of the
   * waiting queue (OPEN → IN_PROGRESS) and assigns it to that admin.
   */
  async addAdminMessage(
    adminId: string,
    ticketId: string,
    content: string,
  ): Promise<SupportMessageView> {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true, status: true, assignedAdminId: true },
    });
    if (!ticket) throw new NotFoundException("Support request not found");
    if (ticket.status === "CLOSED") {
      throw new ConflictException(
        "This support request is closed. Reopen it to reply.",
      );
    }

    return this.appendMessage(
      ticketId,
      { senderId: adminId, senderRole: "ADMIN", content },
      {
        ...(ticket.status === "OPEN" ? { status: "IN_PROGRESS" } : {}),
        ...(ticket.assignedAdminId ? {} : { assignedAdminId: adminId }),
      },
    );
  }

  /** Close (resolved) or reopen a request. Same status = nothing to do. */
  async setStatus(
    ticketId: string,
    status: SupportTicketStatus,
  ): Promise<AdminSupportTicketSummary> {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: adminSummaryInclude,
    });
    if (!ticket) throw new NotFoundException("Support request not found");
    if (ticket.status === status) return this.toAdminSummary(ticket);

    const updated = await prisma.supportTicket.update({
      where: { id: ticketId },
      data: { status, closedAt: status === "CLOSED" ? new Date() : null },
      include: adminSummaryInclude,
    });
    await this.publishUpdated(updated);
    return this.toAdminSummary(updated);
  }

  // ─── Internals ──────────────────────────────────────────────

  private async appendMessage(
    ticketId: string,
    message: {
      senderId: string;
      senderRole: SupportSenderRole;
      content: string;
    },
    ticketChanges: Prisma.SupportTicketUncheckedUpdateInput = {},
  ): Promise<SupportMessageView> {
    const content = message.content.trim();
    const [created, ticket] = await prisma.$transaction([
      prisma.supportMessage.create({
        data: { ticketId, ...message, content },
        include: messageInclude,
      }),
      prisma.supportTicket.update({
        where: { id: ticketId },
        data: { ...ticketChanges, lastMessageAt: new Date() },
      }),
    ]);

    const view = this.toMessageView(created);
    const event: SupportMessageCreatedEvent = {
      ticketId,
      number: ticket.number,
      userId: ticket.userId,
      status: ticket.status,
      message: view,
    };
    await this.publish(SUPPORT_MESSAGE_CREATED_EVENT, event);
    if (Object.keys(ticketChanges).length > 0) {
      await this.publishUpdated(ticket);
    }
    return view;
  }

  private publishUpdated(ticket: {
    id: string;
    number: number;
    userId: string;
    status: SupportTicketStatus;
    assignedAdminId: string | null;
    updatedAt: Date;
  }) {
    const event: SupportTicketUpdatedEvent = {
      ticketId: ticket.id,
      number: ticket.number,
      userId: ticket.userId,
      status: ticket.status,
      assignedAdminId: ticket.assignedAdminId,
      updatedAt: iso(ticket.updatedAt),
    };
    return this.publish(SUPPORT_TICKET_UPDATED_EVENT, event);
  }

  /** A Redis outage must not fail the request (the write already happened). */
  private async publish(channel: string, event: { ticketId: string }) {
    try {
      await this.eventPublisher.publish(channel, event);
    } catch (error) {
      this.logger.error(`Failed to publish ${channel}`, {
        ticketId: event.ticketId,
        error: (error as Error).message,
      });
    }
  }

  private toMessageView(message: MessageRow): SupportMessageView {
    return {
      id: message.id,
      ticketId: message.ticketId,
      senderRole: message.senderRole,
      senderName: message.sender?.name ?? null,
      content: message.content,
      createdAt: iso(message.createdAt),
    };
  }

  private toSummary(ticket: SummaryRow): SupportTicketSummary {
    const last = ticket.messages[0] ?? null;
    return {
      id: ticket.id,
      number: ticket.number,
      supportId: formatSupportTicketId(ticket.number),
      category: ticket.category,
      status: ticket.status,
      createdAt: iso(ticket.createdAt),
      updatedAt: iso(ticket.updatedAt),
      lastMessageAt: iso(ticket.lastMessageAt),
      closedAt: ticket.closedAt ? iso(ticket.closedAt) : null,
      messageCount: ticket._count.messages,
      lastMessage: last
        ? {
            senderRole: last.senderRole,
            preview: supportMessagePreview(last.content, 120),
            createdAt: iso(last.createdAt),
          }
        : null,
      awaitingReply: ticket.status !== "CLOSED" && last?.senderRole === "USER",
    };
  }

  private toAdminSummary(ticket: AdminSummaryRow): AdminSupportTicketSummary {
    return {
      ...this.toSummary(ticket),
      user: ticket.user,
      assignedAdmin: ticket.assignedAdmin,
    };
  }
}
