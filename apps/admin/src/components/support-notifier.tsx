"use client";

import { useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { formatSupportTicketId } from "@creator-hub/shared-types";
import { useSupportEvents } from "@/hooks/use-support-events";
import { t } from "@/i18n/i18n-provider";

/**
 * Toasts a new support request wherever the admin is in the panel (the
 * queue page shows it in its table instead).
 */
export function SupportNotifier() {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  useSupportEvents({
    onTicketCreated: (event) => {
      if (pathnameRef.current === "/support") return;
      toast.info(
        t("support.toasts.newRequest", {
          id: formatSupportTicketId(event.number),
        }),
        {
          description: `${t(`support.categories.${event.category}`)} · ${event.userName || event.userEmail}`,
          duration: 15_000,
          action: {
            label: t("support.toasts.open"),
            onClick: () => router.push(`/support/${event.ticketId}`),
          },
        },
      );
    },
  });

  return null;
}
