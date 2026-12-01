// ============================================================
// SUPPORT CHAT — Contracts shared between the API, the web app
// (user side: Support module) and the admin panel (support queue).
//
// Same transport convention as the rest of the platform (§7):
//   - REST for commands and reads (create ticket, send message…).
//   - domain-events (Redis pub/sub) for "something happened", consumed
//     by the API's SupportListenerService on every replica, which pushes
//     it over Socket.IO and emails the admins (exactly once).
// ============================================================

/** What the user picks after "How can we help you?". Order = UI order. */
export const SUPPORT_CATEGORIES = [
  "PLATFORM_USAGE",
  "PAYMENTS_CREDITS",
  "TECHNICAL_ISSUE",
] as const;

export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export function isSupportCategory(value: unknown): value is SupportCategory {
  return (
    typeof value === "string" &&
    (SUPPORT_CATEGORIES as readonly string[]).includes(value)
  );
}

/**
 * OPEN: waiting in the admin queue · IN_PROGRESS: an admin answered ·
 * CLOSED: resolved (the user starts a new request; an admin can reopen).
 */
export const SUPPORT_TICKET_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "CLOSED",
] as const;

export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];

export function isSupportTicketStatus(
  value: unknown,
): value is SupportTicketStatus {
  return (
    typeof value === "string" &&
    (SUPPORT_TICKET_STATUSES as readonly string[]).includes(value)
  );
}

/** Statuses that still belong to the queue (not closed). */
export const ACTIVE_SUPPORT_TICKET_STATUSES: readonly SupportTicketStatus[] = [
  "OPEN",
  "IN_PROGRESS",
];

export type SupportSenderRole = "USER" | "ADMIN";

/** Longest chat message (characters, after trimming). */
export const SUPPORT_MESSAGE_MAX_LENGTH = 4000;

/**
 * Open (not closed) requests a user may have at once. Every new request
 * emails all admins, so this bounds what one account can trigger.
 */
export const MAX_ACTIVE_SUPPORT_TICKETS = 3;

/** Support ID shown to admins and users: 42 → "SUP-0042". */
export function formatSupportTicketId(number: number): string {
  return `SUP-${String(Math.max(0, Math.trunc(number))).padStart(4, "0")}`;
}

// ─── domain-events channels (Redis pub/sub) ──────────────────

export const SUPPORT_TICKET_CREATED_EVENT = "support.ticket.created";
export const SUPPORT_MESSAGE_CREATED_EVENT = "support.message.created";
export const SUPPORT_TICKET_UPDATED_EVENT = "support.ticket.updated";

// ─── Socket.IO events (API → browsers) ───────────────────────

export const SUPPORT_WS_EVENTS = {
  /** To admins: a new request entered the queue. */
  ticketCreated: "support:ticket_created",
  /** To the ticket's user and to admins: a new chat message. */
  message: "support:message",
  /** To the ticket's user and to admins: status / assignee changed. */
  ticketUpdated: "support:ticket_updated",
} as const;

// ─── Payloads (dates are ISO strings: they travel as JSON) ───

export interface SupportMessageView {
  id: string;
  ticketId: string;
  senderRole: SupportSenderRole;
  /** Admin replies show the admin's name; null for the user's own messages. */
  senderName: string | null;
  content: string;
  createdAt: string;
}

export interface SupportTicketCreatedEvent {
  ticketId: string;
  number: number;
  category: SupportCategory;
  userId: string;
  userName: string | null;
  userEmail: string;
  /** Start of the first message (the email and the queue show it). */
  preview: string;
  createdAt: string;
}

export interface SupportMessageCreatedEvent {
  ticketId: string;
  number: number;
  /** Owner of the ticket: the Socket.IO room the message goes to. */
  userId: string;
  status: SupportTicketStatus;
  message: SupportMessageView;
}

export interface SupportTicketUpdatedEvent {
  ticketId: string;
  number: number;
  userId: string;
  status: SupportTicketStatus;
  assignedAdminId: string | null;
  updatedAt: string;
}

// ─── REST read models (API → web app / admin panel) ──────────

export interface SupportPerson {
  id: string;
  name: string | null;
  email: string;
}

/** Subscription plan of the user who opened a support request. */
export type SupportUserPlan =
  | "FREE"
  | "PAY_AS_YOU_GO"
  | "PREMIUM"
  | "STARTER"
  | "PRO";

export interface SupportUser extends SupportPerson {
  plan: SupportUserPlan;
}

export interface SupportTicketSummary {
  id: string;
  number: number;
  /** "SUP-0042" */
  supportId: string;
  category: SupportCategory;
  status: SupportTicketStatus;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string;
  closedAt: string | null;
  messageCount: number;
  lastMessage: {
    senderRole: SupportSenderRole;
    preview: string;
    createdAt: string;
  } | null;
  /** The user wrote last and nobody answered yet (queue highlight). */
  awaitingReply: boolean;
}

export interface SupportTicketDetail extends SupportTicketSummary {
  messages: SupportMessageView[];
}

export interface AdminSupportTicketSummary extends SupportTicketSummary {
  user: SupportUser;
  assignedAdmin: SupportPerson | null;
}

export interface AdminSupportTicketDetail extends AdminSupportTicketSummary {
  messages: SupportMessageView[];
}

/** GET /admin/support/tickets */
export interface SupportQueuePage {
  data: AdminSupportTicketSummary[];
  meta: { page: number; limit: number; total: number; totalPages: number };
  /** Tickets per status, for the queue's filter tabs. */
  counts: Record<SupportTicketStatus, number>;
}

/** Characters of the first message carried in events and emails. */
export const SUPPORT_PREVIEW_LENGTH = 280;

/** Single-line excerpt of a message (whitespace collapsed, "…" when cut). */
export function supportMessagePreview(
  content: string,
  max = SUPPORT_PREVIEW_LENGTH,
): string {
  const text = content.replace(/\s+/g, " ").trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
