"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  CheckCircle2,
  RotateCcw,
  SendHorizontal,
} from "lucide-react";
import { Badge, Skeleton, cn } from "@creator-hub/ui";
import {
  SUPPORT_MESSAGE_MAX_LENGTH,
  type AdminSupportTicketDetail,
  type SupportMessageView,
  type SupportTicketStatus,
} from "@creator-hub/shared-types";
import api from "@/lib/api";
import {
  SUPPORT_STATUS_BADGE,
  applySupportMessage,
  applySupportTicketUpdate,
} from "@/lib/support";
import { useSupportEvents } from "@/hooks/use-support-events";
import { UserSummaryModal } from "@/components/support/user-summary-modal";
import { useI18n } from "@/i18n/i18n-provider";
import { localizeError } from "@/i18n/errors";

export default function SupportTicketPage() {
  const { t, formatDate } = useI18n();
  const params = useParams<{ id: string }>();
  const ticketId = String(params.id);
  const queryClient = useQueryClient();
  const queryKey = ["support-ticket", ticketId];
  const [draft, setDraft] = useState("");
  const [userModalOpen, setUserModalOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const {
    data: ticket,
    isLoading,
    error,
  } = useQuery({
    queryKey,
    queryFn: async () =>
      (
        await api.get<AdminSupportTicketDetail>(
          `/admin/support/tickets/${encodeURIComponent(ticketId)}`,
        )
      ).data,
    refetchInterval: 30_000,
  });

  const update = (
    fn: (
      t: AdminSupportTicketDetail | undefined,
    ) => AdminSupportTicketDetail | undefined,
  ) => queryClient.setQueryData<AdminSupportTicketDetail>(queryKey, fn);

  const live = useSupportEvents({
    onMessage: (event) => {
      if (event.ticketId !== ticketId) return;
      update((current) => applySupportMessage(current, event));
    },
    onTicketUpdated: (event) => {
      if (event.ticketId !== ticketId) return;
      update((current) => applySupportTicketUpdate(current, event));
      // Names of a new assignee come with the full ticket.
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const messageCount = ticket?.messages.length ?? 0;
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messageCount]);

  const reply = useMutation({
    mutationFn: async (content: string) =>
      (
        await api.post<SupportMessageView>(
          `/admin/support/tickets/${encodeURIComponent(ticketId)}/messages`,
          { content },
        )
      ).data,
    onSuccess: (message) => {
      setDraft("");
      update((current) =>
        applySupportMessage(current, {
          ticketId,
          number: current?.number ?? 0,
          userId: current?.user.id ?? "",
          // The first answer takes the request (the API does the same).
          status:
            current?.status === "OPEN"
              ? "IN_PROGRESS"
              : (current?.status ?? "IN_PROGRESS"),
          message,
        }),
      );
      void queryClient.invalidateQueries({ queryKey: ["support-queue"] });
    },
    onError: (err) =>
      toast.error(localizeError(err, "support.toasts.sendFailed")),
  });

  const setStatus = useMutation({
    mutationFn: (status: SupportTicketStatus) =>
      api.put(`/admin/support/tickets/${encodeURIComponent(ticketId)}/status`, {
        status,
      }),
    onSuccess: (_res, status) => {
      toast.success(
        t(
          status === "CLOSED"
            ? "support.toasts.closed"
            : "support.toasts.reopened",
        ),
      );
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ["support-queue"] });
    },
    onError: (err) =>
      toast.error(localizeError(err, "support.toasts.statusFailed")),
  });

  const send = () => {
    const content = draft.trim();
    if (!content || reply.isPending) return;
    reply.mutate(content);
  };

  const backLink = (
    <Link
      href="/support"
      className="inline-flex min-h-11 items-center gap-1.5 text-sm text-text-muted hover:text-text sm:min-h-0"
    >
      <ArrowLeft size={14} />
      {t("support.back")}
    </Link>
  );

  if (isLoading) {
    return (
      <div className="space-y-4">
        {backLink}
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="space-y-4">
        {backLink}
        <h1 className="text-xl font-bold text-text">{t("support.title")}</h1>
        <p className="text-sm text-error">
          {localizeError(error, "support.toasts.loadFailed")}
        </p>
      </div>
    );
  }

  const closed = ticket.status === "CLOSED";
  const userName = ticket.user.name || ticket.user.email;

  return (
    <div className="space-y-4">
      {backLink}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-xl font-bold text-text sm:text-2xl">
              {ticket.supportId}
            </h1>
            <Badge variant={SUPPORT_STATUS_BADGE[ticket.status]}>
              {t(`support.statuses.${ticket.status}`)}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-text-muted">
            {t(`support.categories.${ticket.category}`)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {live && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-text-muted">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              {t("support.live")}
            </span>
          )}
          <button
            type="button"
            onClick={() => setStatus.mutate(closed ? "IN_PROGRESS" : "CLOSED")}
            disabled={setStatus.isPending}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-text-muted transition-colors hover:bg-surface-elevated hover:text-text disabled:opacity-50 sm:min-h-9"
          >
            {closed ? <RotateCcw size={15} /> : <CheckCircle2 size={15} />}
            {closed ? t("support.reopen") : t("support.close")}
          </button>
        </div>
      </div>

      <dl className="grid gap-3 rounded-xl border border-border bg-surface p-4 text-sm sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-xs text-text-dim">{t("support.from")}</dt>
          <dd className="text-text">{userName}</dd>
          {ticket.user.name && (
            <dd className="break-all text-xs text-text-muted">
              {ticket.user.email}
            </dd>
          )}
          <dd>
            <button
              type="button"
              onClick={() => setUserModalOpen(true)}
              className="text-xs text-primary underline underline-offset-2 hover:text-primary-hover"
            >
              {t("support.editUser")}
            </button>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-text-dim">{t("support.assignedTo")}</dt>
          <dd className="text-text">
            {ticket.assignedAdmin
              ? ticket.assignedAdmin.name || ticket.assignedAdmin.email
              : t("support.unassigned")}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-text-dim">{t("support.openedAt")}</dt>
          <dd className="text-text">
            {formatDate(ticket.createdAt, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </dd>
        </div>
      </dl>

      <section className="flex h-[min(560px,calc(100dvh-16rem))] min-h-[360px] flex-col overflow-hidden rounded-xl border border-border bg-surface">
        <div
          role="log"
          aria-live="polite"
          aria-label={ticket.supportId}
          className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4"
        >
          {ticket.messages.map((message) => {
            const fromAdmin = message.senderRole === "ADMIN";
            return (
              <div
                key={message.id}
                className={cn(
                  "max-w-[85%] rounded-xl px-3 py-2 text-sm",
                  fromAdmin
                    ? "ml-auto rounded-tr-sm border border-primary/20 bg-primary/15 text-text"
                    : "rounded-tl-sm bg-surface-elevated text-text",
                )}
              >
                <p className="whitespace-pre-wrap break-words">
                  {message.content}
                </p>
                <p className="mt-1 text-[10px] text-text-muted">
                  {fromAdmin
                    ? message.senderName || t("support.supportTeam")
                    : message.senderName || ticket.user.email}
                  {" · "}
                  {formatDate(message.createdAt, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </p>
              </div>
            );
          })}
          <div ref={endRef} />
        </div>

        {closed ? (
          <p className="border-t border-border p-4 text-center text-sm text-text-muted">
            {t("support.closedNote")}
          </p>
        ) : (
          <form
            className="border-t border-border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <div className="flex items-end gap-2">
              <textarea
                aria-label={t("support.composer.label")}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder={t("support.composer.placeholder", {
                  name: userName,
                })}
                maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
                rows={2}
                className="block max-h-40 min-h-11 w-full resize-none rounded-lg border border-border bg-bg px-3 py-2.5 text-base text-text placeholder:text-text-dim focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary sm:text-sm"
              />
              <button
                type="submit"
                disabled={!draft.trim() || reply.isPending}
                className="inline-flex h-11 shrink-0 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50"
              >
                <SendHorizontal size={16} />
                {t("support.composer.send")}
              </button>
            </div>
            <p className="mt-1.5 hidden text-[11px] text-text-dim sm:block">
              {t("support.composer.hint")}
            </p>
          </form>
        )}
      </section>

      <UserSummaryModal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        userId={ticket.user.id}
        fallbackName={ticket.user.name}
        fallbackEmail={ticket.user.email}
      />
    </div>
  );
}
