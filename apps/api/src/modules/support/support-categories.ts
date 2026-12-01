import type { SupportCategory } from "@creator-hub/shared-types";

/**
 * English names of the categories for the admin email (emails are English,
 * like the rest of the platform's emails; the apps translate their own).
 */
export const SUPPORT_CATEGORY_LABELS: Record<SupportCategory, string> = {
  PLATFORM_USAGE: "Platform usage inquiries",
  PAYMENTS_CREDITS: "Payment and credit-related issues",
  TECHNICAL_ISSUE: "Platform bugs or technical problems",
};
