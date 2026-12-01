/**
 * Admin → Support: pure helpers for the queue and the chat (no React, so
 * they are unit tested in node — see lib/__tests__/support.spec.ts).
 */
import {
  SUPPORT_CATEGORIES,
  isSupportCategory,
  supportMessagePreview,
  type AdminSupportTicketDetail,
  type SupportCategory,
  type SupportMessageCreatedEvent,
  type SupportTicketStatus,
  type SupportTicketUpdatedEvent,
} from "@creator-hub/shared-types";

/** Queue tabs, in display order ("active" = waiting + in progress). */
export const SUPPORT_QUEUE_FILTERS = [
  "active",
  "OPEN",
  "IN_PROGRESS",
  "CLOSED",
  "all",
] as const;
export type SupportQueueFilter = (typeof SUPPORT_QUEUE_FILTERS)[number];

export function isSupportQueueFilter(
  value: unknown,
): value is SupportQueueFilter {
  return (
    typeof value === "string" &&
    (SUPPORT_QUEUE_FILTERS as readonly string[]).includes(value)
  );
}

export interface SupportQueueQuery {
  status: SupportQueueFilter;
  category: SupportCategory | null;
  page: number;
}

export const DEFAULT_SUPPORT_QUEUE_QUERY: SupportQueueQuery = {
  status: "active",
  category: null,
  page: 1,
};

/** GET /admin/support/tickets?… for a queue view. */
export function supportQueueUrl(query: SupportQueueQuery, limit = 20): string {
  const params = new URLSearchParams({
    status: query.status,
    page: String(Math.max(1, Math.trunc(query.page) || 1)),
    limit: String(limit),
  });
  if (query.category && isSupportCategory(query.category)) {
    params.set("category", query.category);
  }
  return `/admin/support/tickets?${params}`;
}

/** How many requests a tab holds, from the per-status counts. */
export function supportFilterCount(
  filter: SupportQueueFilter,
  counts: Record<SupportTicketStatus, number> | undefined,
): number | null {
  if (!counts) return null;
  switch (filter) {
    case "active":
      return counts.OPEN + counts.IN_PROGRESS;
    case "all":
      return counts.OPEN + counts.IN_PROGRESS + counts.CLOSED;
    default:
      return counts[filter];
  }
}

export const SUPPORT_STATUS_BADGE: Record<
  SupportTicketStatus,
  "warning" | "primary" | "secondary"
> = {
  OPEN: "warning",
  IN_PROGRESS: "primary",
  CLOSED: "secondary",
};

export const SUPPORT_CATEGORY_OPTIONS: readonly SupportCategory[] =
  SUPPORT_CATEGORIES;

/**
 * A live message (`support:message`) into the open conversation. The
 * admin's own reply also comes back over the socket: applied once.
 */
export function applySupportMessage(
  ticket: AdminSupportTicketDetail | undefined,
  event: SupportMessageCreatedEvent,
): AdminSupportTicketDetail | undefined {
  if (!ticket || ticket.id !== event.ticketId) return ticket;
  if (ticket.messages.some((m) => m.id === event.message.id)) {
    return event.status && event.status !== ticket.status
      ? { ...ticket, status: event.status }
      : ticket;
  }
  const { message } = event;
  const status = event.status || ticket.status;
  return {
    ...ticket,
    status,
    messages: [...ticket.messages, message],
    messageCount: ticket.messageCount + 1,
    lastMessageAt: message.createdAt,
    lastMessage: {
      senderRole: message.senderRole,
      preview: supportMessagePreview(message.content, 120),
      createdAt: message.createdAt,
    },
    awaitingReply: status !== "CLOSED" && message.senderRole === "USER",
  };
}

/** A live status change (`support:ticket_updated`). */
export function applySupportTicketUpdate(
  ticket: AdminSupportTicketDetail | undefined,
  event: SupportTicketUpdatedEvent,
): AdminSupportTicketDetail | undefined {
  if (!ticket || ticket.id !== event.ticketId) return ticket;
  const closed = event.status === "CLOSED";
  return {
    ...ticket,
    status: event.status,
    updatedAt: event.updatedAt,
    closedAt: closed ? (ticket.closedAt ?? event.updatedAt) : null,
    awaitingReply: closed ? false : ticket.lastMessage?.senderRole === "USER",
    // The assignee's name arrives with the next fetch; keep it if unchanged.
    assignedAdmin:
      ticket.assignedAdmin?.id === event.assignedAdminId
        ? ticket.assignedAdmin
        : event.assignedAdminId
          ? { id: event.assignedAdminId, name: null, email: "" }
          : null,
  };
}
