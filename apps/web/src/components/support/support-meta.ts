import { Bug, Compass, CreditCard } from "lucide-react";
import type {
  SupportCategory,
  SupportTicketStatus,
} from "@creator-hub/shared-types";

/** Icon of each category (the picker, the list and the chat header). */
export const SUPPORT_CATEGORY_ICONS: Record<SupportCategory, typeof Compass> = {
  PLATFORM_USAGE: Compass,
  PAYMENTS_CREDITS: CreditCard,
  TECHNICAL_ISSUE: Bug,
};

export const SUPPORT_STATUS_BADGE: Record<
  SupportTicketStatus,
  "warning" | "primary" | "default"
> = {
  OPEN: "warning",
  IN_PROGRESS: "primary",
  CLOSED: "default",
};
