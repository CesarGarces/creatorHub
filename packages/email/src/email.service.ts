import { Injectable, Logger } from "@nestjs/common";
import { EmailProvider } from "./email-provider.interface";
import { renderTemplate } from "./templates/template.helper";
import {
  buildCreditStateContent,
  isSafeEmailUrl,
} from "./credit-state-content";
import type {
  VerificationEmailData,
  PasswordResetEmailData,
  PurchaseSuccessEmailData,
  PurchaseFailedEmailData,
  CreditStateEmailContent,
  CreditStateEmailVariables,
  RenderedEmail,
  SupportRequestAdminEmailData,
} from "./interfaces/email.types";

@Injectable()
export class EmailService {
  private logger = new Logger("EmailService");

  constructor(private provider: EmailProvider) {}

  async sendVerificationEmail(
    to: string,
    data: VerificationEmailData,
  ): Promise<{ success: boolean; error?: string }> {
    const html = renderTemplate("verification", {
      code: data.code,
      userName: data.userName,
    });

    const result = await this.provider.send({
      to,
      subject: "Verify your email — Creator Hub",
      html,
    });

    if (!result.success) {
      this.logger.error(`Verification email failed for ${to}`, {
        error: result.error,
      });
    }

    return { success: result.success, error: result.error };
  }

  async sendPasswordResetEmail(
    to: string,
    data: PasswordResetEmailData,
  ): Promise<{ success: boolean; error?: string }> {
    const html = renderTemplate("password-reset", {
      resetUrl: data.resetUrl,
      userName: data.userName,
    });

    const result = await this.provider.send({
      to,
      subject: "Reset your password — Creator Hub",
      html,
    });

    if (!result.success) {
      this.logger.error(`Password reset email failed for ${to}`, {
        error: result.error,
      });
    }

    return { success: result.success, error: result.error };
  }

  async sendPurchaseSuccessEmail(
    to: string,
    data: PurchaseSuccessEmailData,
  ): Promise<{ success: boolean; error?: string }> {
    const html = renderTemplate("purchase-success", {
      userName: data.userName,
      credits: data.credits,
      planName: data.planName,
      amount: data.amount,
      currency: data.currency,
      balance: data.balance,
      activeTools: data.activeTools,
    });

    const result = await this.provider.send({
      to,
      subject: "Thank you for your purchase — Creator Hub",
      html,
    });

    if (!result.success) {
      this.logger.error(`Purchase success email failed for ${to}`, {
        error: result.error,
      });
    }

    return { success: result.success, error: result.error };
  }

  async sendPurchaseFailedEmail(
    to: string,
    data: PurchaseFailedEmailData,
  ): Promise<{ success: boolean; error?: string }> {
    const html = renderTemplate("purchase-failed", {
      userName: data.userName,
      reason: data.reason,
      retryUrl: data.retryUrl,
    });

    const result = await this.provider.send({
      to,
      subject: "Payment could not be processed — Creator Hub",
      html,
    });

    if (!result.success) {
      this.logger.error(`Purchase failed email failed for ${to}`, {
        error: result.error,
      });
    }

    return { success: result.success, error: result.error };
  }

  /** Renders a credit state email (also used by the admin preview). */
  renderCreditStateEmail(
    content: CreditStateEmailContent,
    vars: CreditStateEmailVariables,
  ): RenderedEmail {
    const rendered = buildCreditStateContent(content, vars);
    const html = renderTemplate("credit-state", {
      heading: rendered.heading,
      paragraphs: rendered.paragraphs,
      credits: vars.credits,
      depleted: vars.credits <= 0,
      ctaLabel: rendered.ctaLabel,
      ctaUrl: rendered.ctaUrl,
    });
    return { subject: rendered.subject, html };
  }

  async sendCreditStateEmail(
    to: string,
    content: CreditStateEmailContent,
    vars: CreditStateEmailVariables,
  ): Promise<{ success: boolean; subject: string; error?: string }> {
    const { subject, html } = this.renderCreditStateEmail(content, vars);

    const result = await this.provider.send({ to, subject, html });

    if (!result.success) {
      this.logger.error(`Credit state email failed for ${to}`, {
        error: result.error,
      });
    }

    return { success: result.success, subject, error: result.error };
  }

  /**
   * Tells an admin that a user opened a support request. Every value is
   * HTML-escaped by the template; the subject only carries server-built
   * values (support ID and category label), never user text.
   */
  async sendSupportRequestAdminEmail(
    to: string,
    data: SupportRequestAdminEmailData,
  ): Promise<{ success: boolean; subject: string; error?: string }> {
    const subject = `New support request ${data.supportId} — ${data.categoryLabel}`;
    const html = renderTemplate("support-request", {
      supportId: data.supportId,
      categoryLabel: data.categoryLabel,
      userEmail: data.userEmail,
      userName: data.userName || undefined,
      preview: data.preview || undefined,
      ticketUrl:
        data.ticketUrl && isSafeEmailUrl(data.ticketUrl)
          ? data.ticketUrl
          : undefined,
      adminName: data.adminName || undefined,
    });

    const result = await this.provider.send({ to, subject, html });

    if (!result.success) {
      this.logger.error(`Support request email failed for ${to}`, {
        error: result.error,
      });
    }

    return { success: result.success, subject, error: result.error };
  }
}
