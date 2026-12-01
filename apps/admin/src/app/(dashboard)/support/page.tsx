"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Skeleton, cn } from "@creator-hub/ui";
import type { SupportQueuePage } from "@creator-hub/shared-types";
import api from "@/lib/api";
import {
  DEFAULT_SUPPORT_QUEUE_QUERY,
  SUPPORT_CATEGORY_OPTIONS,
  SUPPORT_QUEUE_FILTERS,
  SUPPORT_STATUS_BADGE,
  supportFilterCount,
  supportQueueUrl,
  type SupportQueueQuery,
} from "@/lib/support";
import { useSupportEvents } from "@/hooks/use-support-events";
import { useI18n } from "@/i18n/i18n-provider";
import { localizeError } from "@/i18n/errors";

const PAGE_SIZE = 20;

export default function SupportQueuePage() {
  const { t, tOptional, formatDate, formatRelativeTime } = useI18n();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState<SupportQueueQuery>(
    DEFAULT_SUPPORT_QUEUE_QUERY,
  );

  const { data, isLoading, error } = useQuery({
    queryKey: ["support-queue", query],
    queryFn: async () =>
      (await api.get<SupportQueuePage>(supportQueueUrl(query, PAGE_SIZE))).data,
    // Live updates come over the socket; this is the safety net.
    refetchInterval: 30_000,
    placeholderData: (previous) => previous,
  });

  // Any change in the queue (new request, reply, status): refetch it, so
  // order, counts and "awaiting reply" stay exactly as the API computes them.
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: ["support-queue"] });
  const live = useSupportEvents({
    onTicketCreated: refresh,
    onMessage: refresh,
    onTicketUpdated: refresh,
  });

  const tickets = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-text sm:text-2xl">
            {t("support.title")}
          </h1>
          <p className="mt-1 text-sm text-text-muted">
            {t("support.subtitle")}
          </p>
        </div>
        {live && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-text-muted">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            {t("support.live")}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div
          role="tablist"
          aria-label={t("support.filters.label")}
          data-scroll-x
          className="-mx-4 flex min-w-0 gap-1 overflow-x-auto px-4 scrollbar-none sm:mx-0 sm:px-0"
        >
          {SUPPORT_QUEUE_FILTERS.map((filter) => {
            const count = supportFilterCount(filter, data?.counts);
            const selected = query.status === filter;
            return (
              <button
                key={filter}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() =>
                  setQuery((q) => ({ ...q, status: filter, page: 1 }))
                }
                className={cn(
                  "flex min-h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors pointer-coarse:min-h-11",
                  selected
                    ? "bg-primary/10 text-primary"
                    : "text-text-muted hover:bg-surface-elevated hover:text-text",
                )}
              >
                {t(`support.filters.${filter}`)}
                {count !== null && (
                  <span className="rounded-full bg-surface-elevated px-1.5 text-xs tabular-nums text-text-muted">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <label className="flex min-w-0 items-center gap-2 text-sm text-text-muted sm:ml-auto">
          <span className="shrink-0">{t("support.categoryFilter")}</span>
          <select
            value={query.category ?? ""}
            onChange={(e) =>
              setQuery((q) => ({
                ...q,
                category:
                  (e.target.value as SupportQueueQuery["category"]) || null,
                page: 1,
              }))
            }
            className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-surface px-2 text-sm text-text pointer-coarse:h-11 sm:flex-none"
          >
            <option value="">{t("support.allCategories")}</option>
            {SUPPORT_CATEGORY_OPTIONS.map((category) => (
              <option key={category} value={category}>
                {t(`support.categories.${category}`)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && !data && (
        <p className="rounded-lg border border-error/30 bg-error/10 p-3 text-sm text-error">
          {localizeError(error, "support.toasts.loadFailed")}
        </p>
      )}

      <div className="@container overflow-hidden rounded-xl border border-border bg-surface">
        <table className="table-stack w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-surface-elevated/50 text-left text-text-muted">
              <th className="px-4 py-3 font-medium">
                {t("support.columns.supportId")}
              </th>
              <th className="px-4 py-3 font-medium">
                {t("support.columns.category")}
              </th>
              <th className="px-4 py-3 font-medium">
                {t("support.columns.user")}
              </th>
              <th className="px-4 py-3 font-medium">
                {t("support.columns.status")}
              </th>
              <th className="px-4 py-3 font-medium">
                {t("support.columns.lastMessage")}
              </th>
              <th className="px-4 py-3 font-medium">
                {t("support.columns.opened")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading &&
              [0, 1, 2].map((i) => (
                <tr key={i}>
                  {["w-24", "w-40", "w-36", "w-20", "w-48", "w-24"].map(
                    (width, j) => (
                      <td key={j} className="px-4 py-3">
                        <Skeleton className={cn("h-5 max-w-full", width)} />
                      </td>
                    ),
                  )}
                </tr>
              ))}

            {!isLoading && tickets.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-10 text-center text-text-muted"
                >
                  {t("support.empty")}
                </td>
              </tr>
            )}

            {tickets.map((ticket) => (
              <tr key={ticket.id} className="hover:bg-surface-elevated/30">
                <td className="px-4 py-3" data-primary>
                  <Link
                    href={`/support/${ticket.id}`}
                    aria-label={t("support.openChat", { id: ticket.supportId })}
                    className="font-mono font-semibold text-primary underline-offset-2 hover:underline"
                  >
                    {ticket.supportId}
                  </Link>
                  {ticket.awaitingReply && (
                    <span className="ml-2 inline-flex items-center gap-1 text-xs text-warning">
                      <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                      {t("support.awaitingReply")}
                    </span>
                  )}
                </td>
                <td
                  className="px-4 py-3 text-text"
                  data-label={t("support.columns.category")}
                >
                  {t(`support.categories.${ticket.category}`)}
                </td>
                <td
                  className="px-4 py-3"
                  data-label={t("support.columns.user")}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="block text-text">
                        {ticket.user.name || ticket.user.email}
                      </span>
                      <Badge
                        variant={
                          ticket.user.plan === "FREE" ? "free" : "premium"
                        }
                        size="sm"
                      >
                        {tOptional(
                          `common.plans.${ticket.user.plan}`,
                          ticket.user.plan,
                        )}
                      </Badge>
                    </div>
                    {ticket.user.name && (
                      <span className="block break-all text-xs text-text-dim">
                        {ticket.user.email}
                      </span>
                    )}
                  </div>
                </td>
                <td
                  className="px-4 py-3"
                  data-label={t("support.columns.status")}
                >
                  <Badge variant={SUPPORT_STATUS_BADGE[ticket.status]}>
                    {t(`support.statuses.${ticket.status}`)}
                  </Badge>
                </td>
                <td
                  className="px-4 py-3 lg:max-w-xs"
                  data-label={t("support.columns.lastMessage")}
                >
                  {ticket.lastMessage && (
                    <div className="min-w-0">
                      <span className="line-clamp-2 text-text-muted">
                        {ticket.lastMessage.senderRole === "ADMIN"
                          ? `${t("support.supportTeam")}: `
                          : ""}
                        {ticket.lastMessage.preview}
                      </span>
                      <span className="block text-xs text-text-dim">
                        {formatRelativeTime(ticket.lastMessageAt)}
                      </span>
                    </div>
                  )}
                </td>
                <td
                  className="whitespace-nowrap px-4 py-3 text-text-muted"
                  data-label={t("support.columns.opened")}
                >
                  {formatDate(ticket.createdAt, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={meta.page <= 1}
            onClick={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}
            className="min-h-11 rounded-lg border border-border px-3 text-sm text-text-muted disabled:opacity-50 sm:min-h-9"
          >
            {t("common.previous")}
          </button>
          <span className="text-sm text-text-muted">
            {t("common.pageOf", { page: meta.page, total: meta.totalPages })}
          </span>
          <button
            type="button"
            disabled={meta.page >= meta.totalPages}
            onClick={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}
            className="min-h-11 rounded-lg border border-border px-3 text-sm text-text-muted disabled:opacity-50 sm:min-h-9"
          >
            {t("common.next")}
          </button>
        </div>
      )}
    </div>
  );
}
