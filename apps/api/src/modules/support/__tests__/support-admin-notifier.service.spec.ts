import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Logger } from "@nestjs/common";

vi.mock("@creator-hub/database", async (importOriginal) => {
  const { prismaMock } = await import("../../../__tests__/helpers/prisma-mock");
  return { ...(await importOriginal<object>()), prisma: prismaMock };
});

import {
  prismaMock,
  resetPrismaMock,
} from "../../../__tests__/helpers/prisma-mock";
import { SupportAdminNotifierService } from "../support-admin-notifier.service";
import type { SupportTicketCreatedEvent } from "@creator-hub/shared-types";

const event: SupportTicketCreatedEvent = {
  ticketId: "t1",
  number: 42,
  category: "PAYMENTS_CREDITS",
  userId: "u1",
  userName: "Ana",
  userEmail: "ana@example.com",
  preview: "I was charged twice",
  createdAt: "2026-12-04T10:00:00.000Z",
};

const ADMINS = [
  { email: "laura@admin.com", name: "Laura" },
  { email: "omar@admin.com", name: null },
];

function setup() {
  const email = {
    sendSupportRequestAdminEmail: vi.fn().mockResolvedValue({
      success: true,
      subject: "s",
    }),
  };
  return { email, notifier: new SupportAdminNotifierService(email as never) };
}

const env = { ...process.env };

beforeEach(() => {
  resetPrismaMock();
  vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  prismaMock.supportTicket.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.user.findMany.mockResolvedValue(ADMINS);
  process.env.ADMIN_URL = "https://admin.example.com/";
});

afterEach(() => {
  process.env = { ...env };
});

describe("SupportAdminNotifierService", () => {
  it("emails every active admin with the support ID, category and a link", async () => {
    const { notifier, email } = setup();

    const outcome = await notifier.notifyAdmins(event);

    expect(outcome).toEqual({ status: "notified", sent: 2, failed: 0 });
    expect(prismaMock.user.findMany).toHaveBeenCalledWith({
      where: { role: "ADMIN", isActive: true },
      select: { email: true, name: true },
    });
    expect(email.sendSupportRequestAdminEmail).toHaveBeenCalledTimes(2);
    expect(email.sendSupportRequestAdminEmail).toHaveBeenCalledWith(
      "laura@admin.com",
      {
        supportId: "SUP-0042",
        categoryLabel: "Payment and credit-related issues",
        userEmail: "ana@example.com",
        userName: "Ana",
        preview: "I was charged twice",
        ticketUrl: "https://admin.example.com/support/t1",
        adminName: "Laura",
      },
    );
    expect(
      email.sendSupportRequestAdminEmail.mock.calls[1]![1].adminName,
    ).toBeNull();
  });

  it("claims the ticket atomically so only one API replica sends", async () => {
    const { notifier, email } = setup();
    prismaMock.supportTicket.updateMany.mockResolvedValue({ count: 0 });

    const outcome = await notifier.notifyAdmins(event);

    const claim = prismaMock.supportTicket.updateMany.mock.calls[0]![0];
    expect(claim.where).toEqual({ id: "t1", adminsNotifiedAt: null });
    expect(claim.data.adminsNotifiedAt).toBeInstanceOf(Date);
    expect(outcome).toEqual({ status: "already-notified" });
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
    expect(email.sendSupportRequestAdminEmail).not.toHaveBeenCalled();
  });

  it("reports when there is no admin to notify", async () => {
    const { notifier, email } = setup();
    prismaMock.user.findMany.mockResolvedValue([]);

    expect(await notifier.notifyAdmins(event)).toEqual({ status: "no-admins" });
    expect(email.sendSupportRequestAdminEmail).not.toHaveBeenCalled();
  });

  it("one failing address (or a thrown error) doesn't stop the others", async () => {
    const { notifier, email } = setup();
    prismaMock.user.findMany.mockResolvedValue([
      ...ADMINS,
      { email: "third@admin.com", name: "Third" },
    ]);
    email.sendSupportRequestAdminEmail
      .mockResolvedValueOnce({ success: false, subject: "s", error: "bounce" })
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({ success: true, subject: "s" });

    const outcome = await notifier.notifyAdmins(event);

    expect(outcome).toEqual({ status: "notified", sent: 1, failed: 2 });
    expect(Logger.prototype.error).toHaveBeenCalledTimes(2);
  });

  it("links to the admin panel in development without ADMIN_URL", async () => {
    const { notifier, email } = setup();
    delete process.env.ADMIN_URL;
    process.env.NODE_ENV = "development";

    await notifier.notifyAdmins(event);

    expect(email.sendSupportRequestAdminEmail.mock.calls[0]![1].ticketUrl).toBe(
      "http://localhost:3003/support/t1",
    );
  });

  it("never links to localhost in production (no ADMIN_URL → no link)", async () => {
    const { notifier, email } = setup();
    delete process.env.ADMIN_URL;
    process.env.NODE_ENV = "production";

    await notifier.notifyAdmins(event);

    expect(
      email.sendSupportRequestAdminEmail.mock.calls[0]![1].ticketUrl,
    ).toBeNull();
  });
});
