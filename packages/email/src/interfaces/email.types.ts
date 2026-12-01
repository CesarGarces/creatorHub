export interface EmailResult {
  id: string;
  success: boolean;
  error?: string;
}

export interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
}

export interface VerificationEmailData {
  code: string;
  userName?: string;
}

export interface PasswordResetEmailData {
  resetUrl: string;
  userName?: string;
}

export interface PurchaseSuccessEmailData {
  userName?: string;
  credits: number;
  planName?: string;
  amount?: number;
  currency?: string;
  balance?: number;
  activeTools?: string[];
}

export interface PurchaseFailedEmailData {
  userName?: string;
  reason?: string;
  retryUrl?: string;
}

/** Admin-editable content of a credit state email (CreditEmailTrigger). */
export interface CreditStateEmailContent {
  subject: string;
  heading: string;
  body: string;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
}

/** Values substituted for {{variables}} in {@link CreditStateEmailContent}. */
export interface CreditStateEmailVariables {
  name: string;
  credits: number;
  threshold: number;
  purchaseUrl: string;
}

/** "New support request" email sent to every admin (support chat). */
export interface SupportRequestAdminEmailData {
  /** "SUP-0042" */
  supportId: string;
  /** Human label of the category the user picked. */
  categoryLabel: string;
  userEmail: string;
  userName?: string | null;
  /** One-line start of the user's first message. */
  preview?: string;
  /** Admin panel link to the chat (dropped unless http/https). */
  ticketUrl?: string | null;
  /** Greets the recipient admin by name. */
  adminName?: string | null;
}

export interface RenderedEmail {
  subject: string;
  html: string;
}
