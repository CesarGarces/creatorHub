"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  SUPPORT_WS_EVENTS,
  formatSupportTicketId,
  type SupportMessageCreatedEvent,
  type SupportTicketUpdatedEvent,
} from "@creator-hub/shared-types";
import { cn } from "@creator-hub/ui";
import { TopBar } from "@/components/layout/top-bar";
import { SupportChat } from "@/components/support/support-chat";
import { SupportTicketList } from "@/components/support/support-ticket-list";
import { connectSocket } from "@/lib/socket";
import { useSupportStore } from "@/store/support.store";
import { useI18n } from "@/i18n/i18n-provider";
import { t as translateNow } from "@/i18n/runtime";

export default function SupportPage() {
  const { t } = useI18n();
  const fetchTickets = useSupportStore((s) => s.fetchTickets);
  const openTicket = useSupportStore((s) => s.openTicket);
  const startNewRequest = useSupportStore((s) => s.startNewRequest);
  const activeTicketId = useSupportStore((s) => s.activeTicketId);
  const hasLoaded = useSupportStore((s) => s.hasLoadedTickets);
  const ticketCount = useSupportStore((s) => s.tickets.length);
  const error = useSupportStore((s) => s.error);
  // Phones show one pane at a time: the list, or the chat.
  const [composing, setComposing] = useState(false);
  const showChat =
    !!activeTicketId || composing || (hasLoaded && ticketCount === 0);

  useEffect(() => {
    void fetchTickets();
  }, [fetchTickets]);

  useEffect(() => {
    if (error && !hasLoaded) toast.error(error);
  }, [error, hasLoaded]);

  // Live replies and status changes (API → Redis → API → Socket.IO).
  useEffect(() => {
    const socket = connectSocket();
    if (!socket) return;

    const onMessage = (event: SupportMessageCreatedEvent) => {
      const store = useSupportStore.getState();
      store.applyMessageEvent(event);
      // The conversation on screen already shows it.
      if (
        event.message.senderRole === "ADMIN" &&
        store.activeTicketId !== event.ticketId
      ) {
        toast.info(
          translateNow("support.toasts.newReply", {
            id: formatSupportTicketId(event.number),
          }),
          {
            action: {
              label: translateNow("support.toasts.open"),
              onClick: () =>
                void useSupportStore.getState().openTicket(event.ticketId),
            },
          },
        );
      }
    };
    const onUpdated = (event: SupportTicketUpdatedEvent) => {
      const store = useSupportStore.getState();
      store.applyTicketUpdate(event);
      // The conversation on screen shows its new status itself.
      if (
        event.status === "CLOSED" &&
        store.activeTicketId !== event.ticketId
      ) {
        toast.info(
          translateNow("support.toasts.closed", {
            id: formatSupportTicketId(event.number),
          }),
        );
      }
    };

    function attach() {
      socket!.on(SUPPORT_WS_EVENTS.message, onMessage);
      socket!.on(SUPPORT_WS_EVENTS.ticketUpdated, onUpdated);
    }

    if (socket.connected) attach();
    else {
      socket.on("connect", attach);
      socket.connect();
    }

    return () => {
      socket.off("connect", attach);
      // Only this page's handlers (other listeners of these events stay).
      socket.off(SUPPORT_WS_EVENTS.message, onMessage);
      socket.off(SUPPORT_WS_EVENTS.ticketUpdated, onUpdated);
    };
  }, []);

  const handleNewRequest = () => {
    startNewRequest();
    setComposing(true);
  };
  const handleOpen = (ticketId: string) => {
    setComposing(false);
    void openTicket(ticketId);
  };
  const handleBack = () => {
    startNewRequest();
    setComposing(false);
  };

  return (
    <div className="flex flex-col lg:h-full">
      <TopBar title={t("support.title")} />

      <div className="flex flex-col gap-4 p-4 sm:p-6 lg:min-h-0 lg:flex-1">
        <p className="text-sm text-text-muted">{t("support.subtitle")}</p>

        <div className="grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-3">
          <section
            aria-label={t("support.yourRequests")}
            className={cn(
              "overflow-hidden rounded-xl border border-border bg-surface lg:col-span-1",
              showChat && "hidden lg:block",
            )}
          >
            <SupportTicketList
              onNewRequest={handleNewRequest}
              onOpen={handleOpen}
            />
          </section>

          <section
            aria-label={t("support.title")}
            className={cn(
              "h-[min(640px,calc(100dvh-11rem))] overflow-hidden rounded-xl border border-border bg-surface lg:col-span-2 lg:h-auto lg:min-h-[480px]",
              !showChat && "hidden lg:block",
            )}
          >
            <SupportChat
              onBack={hasLoaded && ticketCount > 0 ? handleBack : undefined}
            />
          </section>
        </div>
      </div>
    </div>
  );
}
