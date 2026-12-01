"use client";

import { MessageCirclePlus } from "lucide-react";
import { Badge, Button, Skeleton, cn } from "@creator-hub/ui";
import { useSupportStore } from "@/store/support.store";
import { useI18n } from "@/i18n/i18n-provider";
import { SUPPORT_CATEGORY_ICONS, SUPPORT_STATUS_BADGE } from "./support-meta";

interface SupportTicketListProps {
  onNewRequest: () => void;
  onOpen: (ticketId: string) => void;
}

/** The user's support requests, most recent conversation first. */
export function SupportTicketList({
  onNewRequest,
  onOpen,
}: SupportTicketListProps) {
  const { t, formatRelativeTime } = useI18n();
  const tickets = useSupportStore((s) => s.tickets);
  const isLoading = useSupportStore((s) => s.isLoadingTickets);
  const hasLoaded = useSupportStore((s) => s.hasLoadedTickets);
  const activeTicketId = useSupportStore((s) => s.activeTicketId);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-text">
          {t("support.yourRequests")}
        </h2>
        <Button
          size="sm"
          variant="secondary"
          onClick={onNewRequest}
          className="pointer-coarse:h-11"
        >
          <MessageCirclePlus size={14} />
          {t("support.newRequest")}
        </Button>
      </div>

      {isLoading && !hasLoaded ? (
        <div className="space-y-2 p-4" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 rounded-lg" />
          ))}
        </div>
      ) : tickets.length === 0 ? (
        <p className="p-4 text-sm text-text-muted">{t("support.noRequests")}</p>
      ) : (
        <ul className="flex-1 divide-y divide-border overflow-y-auto overscroll-contain">
          {tickets.map((ticket) => {
            const Icon = SUPPORT_CATEGORY_ICONS[ticket.category];
            const isActive = ticket.id === activeTicketId;
            return (
              <li key={ticket.id}>
                <button
                  type="button"
                  onClick={() => onOpen(ticket.id)}
                  aria-current={isActive ? "true" : undefined}
                  className={cn(
                    "w-full px-4 py-3 text-left transition-colors hover:bg-surface-elevated",
                    isActive && "bg-surface-elevated",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-primary">
                      {ticket.supportId}
                    </span>
                    <Badge variant={SUPPORT_STATUS_BADGE[ticket.status]}>
                      {t(`support.statuses.${ticket.status}`)}
                    </Badge>
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-text">
                    <Icon size={14} className="shrink-0 text-text-dim" />
                    <span className="truncate">
                      {t(`support.categories.${ticket.category}.label`)}
                    </span>
                  </p>
                  {ticket.lastMessage && (
                    <p className="mt-0.5 truncate text-xs text-text-muted">
                      {ticket.lastMessage.senderRole === "ADMIN"
                        ? `${t("support.teamName")}: `
                        : `${t("support.you")}: `}
                      {ticket.lastMessage.preview}
                    </p>
                  )}
                  <p className="mt-0.5 text-[11px] text-text-dim">
                    {formatRelativeTime(ticket.lastMessageAt)}
                  </p>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
