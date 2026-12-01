import { Injectable, Logger } from "@nestjs/common";
import { prisma } from "@creator-hub/database";
import { EmailService } from "@creator-hub/email";
import {
  formatSupportTicketId,
  type SupportTicketCreatedEvent,
} from "@creator-hub/shared-types";
import { SUPPORT_CATEGORY_LABELS } from "./support-categories";

export type SupportAdminNotifyOutcome =
  | { status: "already-notified" }
  | { status: "no-admins" }
  | { status: "notified"; sent: number; failed: number };

const DEV_ADMIN_URL = "http://localhost:3003";

/**
 * Emails every active admin when a user opens a support request.
 *
 * The `support.ticket.created` event reaches every API replica (Redis
 * pub/sub), so the first replica to set `SupportTicket.adminsNotifiedAt`
 * (an atomic conditional update) is the only one that sends — the same
 * exactly-once idea as credit state emails (CreditEmailLog.dedupeKey).
 */
@Injectable()
export class SupportAdminNotifierService {
  private readonly logger = new Logger(SupportAdminNotifierService.name);

  constructor(private readonly emailService: EmailService) {}

  async notifyAdmins(
    event: SupportTicketCreatedEvent,
  ): Promise<SupportAdminNotifyOutcome> {
    const claim = await prisma.supportTicket.updateMany({
      where: { id: event.ticketId, adminsNotifiedAt: null },
      data: { adminsNotifiedAt: new Date() },
    });
    if (claim.count === 0) return { status: "already-notified" };

    const admins = await prisma.user.findMany({
      where: { role: "ADMIN", isActive: true },
      select: { email: true, name: true },
    });
    if (admins.length === 0) {
      this.logger.warn(
        `No active admin to notify about support request ${event.ticketId}`,
      );
      return { status: "no-admins" };
    }

    const supportId = formatSupportTicketId(event.number);
    const categoryLabel =
      SUPPORT_CATEGORY_LABELS[event.category] ?? event.category;
    const ticketUrl = this.ticketUrl(event.ticketId);

    // One email per admin: a failing address doesn't stop the others.
    const results = await Promise.allSettled(
      admins.map((admin) =>
        this.emailService.sendSupportRequestAdminEmail(admin.email, {
          supportId,
          categoryLabel,
          userEmail: event.userEmail,
          userName: event.userName,
          preview: event.preview,
          ticketUrl,
          adminName: admin.name,
        }),
      ),
    );

    let sent = 0;
    results.forEach((result, i) => {
      if (result.status === "fulfilled" && result.value.success) {
        sent++;
        return;
      }
      this.logger.error(`Support request email to an admin failed`, {
        ticketId: event.ticketId,
        admin: admins[i]?.email,
        error:
          result.status === "rejected"
            ? (result.reason as Error)?.message
            : result.value.error,
      });
    });

    this.logger.log(
      `Support request ${supportId} (${event.category}): emailed ${sent}/${admins.length} admins`,
    );
    return { status: "notified", sent, failed: admins.length - sent };
  }

  /** Admin panel chat link; none in production without ADMIN_URL. */
  private ticketUrl(ticketId: string): string | null {
    const base = (process.env.ADMIN_URL ?? "").trim().replace(/\/+$/, "");
    if (base) return `${base}/support/${encodeURIComponent(ticketId)}`;
    return process.env.NODE_ENV === "production"
      ? null
      : `${DEV_ADMIN_URL}/support/${encodeURIComponent(ticketId)}`;
  }
}
