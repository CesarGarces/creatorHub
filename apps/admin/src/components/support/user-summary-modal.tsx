"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Badge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Skeleton,
} from "@creator-hub/ui";
import api from "@/lib/api";
import type { User } from "@/types";
import { useI18n } from "@/i18n/i18n-provider";
import { localizeError } from "@/i18n/errors";

interface UserSummaryModalProps {
  open: boolean;
  onClose: () => void;
  userId: string | null;
  fallbackName?: string | null;
  fallbackEmail?: string;
  /** Seed the modal when the caller already has the user (no loading flash). */
  initialUser?: User | null;
}

export function UserSummaryModal({
  open,
  onClose,
  userId,
  fallbackName,
  fallbackEmail,
  initialUser,
}: UserSummaryModalProps) {
  const { t, tOptional, formatNumber } = useI18n();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  const {
    data: user,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["admin-user", userId],
    queryFn: async () =>
      (await api.get<User>(`/admin/users/${encodeURIComponent(userId ?? "")}`))
        .data,
    enabled: open && Boolean(userId),
    initialData: initialUser ?? undefined,
    staleTime: 30_000,
  });

  const displayName =
    user?.name || fallbackName || user?.email || fallbackEmail;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md" onClose={onClose}>
        <DialogHeader>
          <DialogTitle>{t("support.userDetails.title")}</DialogTitle>
          <DialogDescription>
            {t("support.userDetails.subtitle")}
          </DialogDescription>
        </DialogHeader>

        {!mounted || (isLoading && !user) ? (
          <div className="space-y-3 px-5 py-4 sm:px-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : !user ? (
          <p className="px-5 py-6 text-sm text-error sm:px-6">
            {localizeError(error, "support.userDetails.loadFailed")}
          </p>
        ) : (
          <dl className="space-y-3 px-5 py-4 text-sm sm:px-6">
            <div className="flex items-start justify-between gap-4">
              <dt className="text-text-dim">{t("support.userDetails.name")}</dt>
              <dd className="text-right font-medium text-text">
                {displayName || t("support.userDetails.noName")}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4">
              <dt className="text-text-dim">
                {t("support.userDetails.email")}
              </dt>
              <dd className="break-all text-right text-text">{user.email}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-text-dim">{t("support.userDetails.plan")}</dt>
              <dd>
                <Badge
                  variant={user.plan === "FREE" ? "free" : "premium"}
                  size="sm"
                >
                  {tOptional(`common.plans.${user.plan}`, user.plan)}
                </Badge>
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 border-t border-border pt-3">
              <dt className="text-text-dim">
                {t("support.userDetails.currentCredits")}
              </dt>
              <dd className="text-right font-semibold tabular-nums text-text">
                {formatNumber(user.currentCredits)}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4">
              <dt className="text-text-dim">
                {t("support.userDetails.purchasedCredits")}
              </dt>
              <dd className="text-right font-semibold tabular-nums text-text">
                {formatNumber(user.purchasedCredits)}
              </dd>
            </div>
          </dl>
        )}
      </DialogContent>
    </Dialog>
  );
}
