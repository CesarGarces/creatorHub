import { create } from "zustand";
import type {
  SupportCategory,
  SupportMessageCreatedEvent,
  SupportMessageView,
  SupportTicketDetail,
  SupportTicketSummary,
  SupportTicketUpdatedEvent,
} from "@creator-hub/shared-types";
import { supportMessagePreview } from "@creator-hub/shared-types";
import { localizeError } from "@/i18n/errors";
import api from "@/lib/api";

interface ApiEnvelope<T> {
  success: boolean;
  data: T;
}

/**
 * Support chat (web → Support). Two modes:
 *  - new request: "How can we help you?" → pick a category → first message
 *    creates the request (POST /support/tickets);
 *  - an open conversation (activeTicket) that receives live messages from
 *    the admins over Socket.IO (`support:message`, `support:ticket_updated`).
 */
interface SupportState {
  tickets: SupportTicketSummary[];
  isLoadingTickets: boolean;
  hasLoadedTickets: boolean;
  /** The conversation on screen; null = the new request flow. */
  activeTicketId: string | null;
  activeTicket: SupportTicketDetail | null;
  isLoadingTicket: boolean;
  /** New request flow: the category picked (null = not picked yet). */
  draftCategory: SupportCategory | null;
  isSending: boolean;
  error: string | null;

  fetchTickets: () => Promise<void>;
  openTicket: (ticketId: string) => Promise<void>;
  startNewRequest: () => void;
  pickCategory: (category: SupportCategory | null) => void;
  /** Sends in the open conversation, or creates the request. */
  sendMessage: (content: string) => Promise<SupportTicketDetail | boolean>;
  /** A message of a request (socket push, or the user's own POST reply). */
  applyMessageEvent: (
    event: Pick<SupportMessageCreatedEvent, "ticketId" | "status" | "message">,
  ) => void;
  applyTicketUpdate: (event: SupportTicketUpdatedEvent) => void;
}

/** Appends a message once (it also comes back over the socket). */
function withMessage(
  messages: SupportMessageView[],
  message: SupportMessageView,
): SupportMessageView[] {
  return messages.some((m) => m.id === message.id)
    ? messages
    : [...messages, message];
}

/** The request's row in the list after a new message. */
function touchSummary<T extends SupportTicketSummary>(
  ticket: T,
  message: SupportMessageView,
  seenBefore: boolean,
): T {
  return {
    ...ticket,
    lastMessageAt: message.createdAt,
    messageCount: ticket.messageCount + (seenBefore ? 0 : 1),
    lastMessage: {
      senderRole: message.senderRole,
      preview: supportMessagePreview(message.content, 120),
      createdAt: message.createdAt,
    },
    awaitingReply: ticket.status !== "CLOSED" && message.senderRole === "USER",
  };
}

/** Most recent conversation first, like GET /support/tickets. */
const byLastMessage = (a: SupportTicketSummary, b: SupportTicketSummary) =>
  b.lastMessageAt.localeCompare(a.lastMessageAt);

export const useSupportStore = create<SupportState>()((set, get) => ({
  tickets: [],
  isLoadingTickets: false,
  hasLoadedTickets: false,
  activeTicketId: null,
  activeTicket: null,
  isLoadingTicket: false,
  draftCategory: null,
  isSending: false,
  error: null,

  fetchTickets: async () => {
    set({ isLoadingTickets: true, error: null });
    try {
      const res =
        await api.get<ApiEnvelope<SupportTicketSummary[]>>("/support/tickets");
      set({ tickets: res.data, hasLoadedTickets: true });
    } catch (err) {
      set({ error: localizeError(err, "support.toasts.loadFailed") });
    } finally {
      set({ isLoadingTickets: false });
    }
  },

  openTicket: async (ticketId) => {
    set({
      activeTicketId: ticketId,
      isLoadingTicket: true,
      draftCategory: null,
      error: null,
    });
    try {
      const res = await api.get<ApiEnvelope<SupportTicketDetail>>(
        `/support/tickets/${encodeURIComponent(ticketId)}`,
      );
      // The user may have opened another one meanwhile.
      if (get().activeTicketId === ticketId) set({ activeTicket: res.data });
    } catch (err) {
      if (get().activeTicketId === ticketId) {
        set({
          activeTicketId: null,
          activeTicket: null,
          error: localizeError(err, "support.toasts.loadFailed"),
        });
      }
    } finally {
      if (get().activeTicketId === ticketId || !get().activeTicketId) {
        set({ isLoadingTicket: false });
      }
    }
  },

  startNewRequest: () =>
    set({
      activeTicketId: null,
      activeTicket: null,
      draftCategory: null,
      isLoadingTicket: false,
      error: null,
    }),

  pickCategory: (category) => set({ draftCategory: category }),

  sendMessage: async (raw) => {
    const content = raw.trim();
    const { activeTicket, draftCategory, isSending } = get();
    if (!content || isSending) return false;

    set({ isSending: true, error: null });
    try {
      if (activeTicket) {
        const res = await api.post<ApiEnvelope<SupportMessageView>>(
          `/support/tickets/${encodeURIComponent(activeTicket.id)}/messages`,
          { content },
        );
        get().applyMessageEvent({
          ticketId: activeTicket.id,
          status: activeTicket.status,
          message: res.data,
        });
        return true;
      }

      if (!draftCategory) return false;
      const res = await api.post<ApiEnvelope<SupportTicketDetail>>(
        "/support/tickets",
        { category: draftCategory, message: content },
      );
      const ticket = res.data;
      set((state) => ({
        activeTicketId: ticket.id,
        activeTicket: ticket,
        draftCategory: null,
        tickets: [ticket, ...state.tickets.filter((t) => t.id !== ticket.id)],
      }));
      return ticket;
    } catch (err) {
      set({
        error: localizeError(
          err,
          activeTicket
            ? "support.toasts.sendFailed"
            : "support.toasts.createFailed",
        ),
      });
      return false;
    } finally {
      set({ isSending: false });
    }
  },

  applyMessageEvent: (event) =>
    set((state) => {
      const { message } = event;
      const active =
        state.activeTicket?.id === event.ticketId ? state.activeTicket : null;
      const seen = !!active?.messages.some((m) => m.id === message.id);

      const tickets = state.tickets
        .map((t) =>
          t.id === event.ticketId
            ? touchSummary(
                { ...t, status: event.status || t.status },
                message,
                seen ||
                  (t.lastMessage?.createdAt === message.createdAt &&
                    t.lastMessage.senderRole === message.senderRole),
              )
            : t,
        )
        .sort(byLastMessage);

      if (!active) return { tickets };
      return {
        tickets,
        activeTicket: {
          ...touchSummary(
            { ...active, status: event.status || active.status },
            message,
            seen,
          ),
          messages: withMessage(active.messages, message),
        },
      };
    }),

  applyTicketUpdate: (event) =>
    set((state) => {
      const patch = (t: SupportTicketSummary) => ({
        status: event.status,
        updatedAt: event.updatedAt,
        closedAt:
          event.status === "CLOSED" ? (t.closedAt ?? event.updatedAt) : null,
        awaitingReply: event.status === "CLOSED" ? false : t.awaitingReply,
      });
      return {
        tickets: state.tickets.map((t) =>
          t.id === event.ticketId ? { ...t, ...patch(t) } : t,
        ),
        activeTicket:
          state.activeTicket?.id === event.ticketId
            ? { ...state.activeTicket, ...patch(state.activeTicket) }
            : state.activeTicket,
      };
    }),
}));
