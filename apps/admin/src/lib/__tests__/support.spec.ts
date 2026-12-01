import { describe, expect, it } from "vitest";
import type {
  AdminSupportTicketDetail,
  SupportMessageCreatedEvent,
  SupportTicketUpdatedEvent,
} from "@creator-hub/shared-types";
import {
  DEFAULT_SUPPORT_QUEUE_QUERY,
  SUPPORT_QUEUE_FILTERS,
  applySupportMessage,
  applySupportTicketUpdate,
  isSupportQueueFilter,
  supportFilterCount,
  supportQueueUrl,
} from "../support";

const ticket: AdminSupportTicketDetail = {
  id: "t1",
  number: 42,
  supportId: "SUP-0042",
  category: "PAYMENTS_CREDITS",
  status: "OPEN",
  createdAt: "2026-12-04T10:00:00.000Z",
  updatedAt: "2026-12-04T10:00:00.000Z",
  lastMessageAt: "2026-12-04T10:00:00.000Z",
  closedAt: null,
  messageCount: 1,
  lastMessage: {
    senderRole: "USER",
    preview: "I was charged twice",
    createdAt: "2026-12-04T10:00:00.000Z",
  },
  awaitingReply: true,
  user: {
    id: "u1",
    name: "Ana",
    email: "ana@example.com",
    plan: "PREMIUM",
  },
  assignedAdmin: null,
  messages: [
    {
      id: "m1",
      ticketId: "t1",
      senderRole: "USER",
      senderName: "Ana",
      content: "I was charged twice",
      createdAt: "2026-12-04T10:00:00.000Z",
    },
  ],
};

const replyEvent: SupportMessageCreatedEvent = {
  ticketId: "t1",
  number: 42,
  userId: "u1",
  status: "IN_PROGRESS",
  message: {
    id: "m2",
    ticketId: "t1",
    senderRole: "ADMIN",
    senderName: "Laura",
    content: "Refunded — sorry about that!",
    createdAt: "2026-12-04T10:05:00.000Z",
  },
};

describe("support queue", () => {
  it("starts on the requests still waiting or in progress", () => {
    expect(DEFAULT_SUPPORT_QUEUE_QUERY).toEqual({
      status: "active",
      category: null,
      page: 1,
    });
    expect(SUPPORT_QUEUE_FILTERS).toEqual([
      "active",
      "OPEN",
      "IN_PROGRESS",
      "CLOSED",
      "all",
    ]);
    expect(isSupportQueueFilter("CLOSED")).toBe(true);
    expect(isSupportQueueFilter("pending")).toBe(false);
  });

  it("builds the API query for a tab, a category and a page", () => {
    expect(supportQueueUrl(DEFAULT_SUPPORT_QUEUE_QUERY)).toBe(
      "/admin/support/tickets?status=active&page=1&limit=20",
    );
    expect(
      supportQueueUrl(
        { status: "CLOSED", category: "TECHNICAL_ISSUE", page: 3 },
        50,
      ),
    ).toBe(
      "/admin/support/tickets?status=CLOSED&page=3&limit=50&category=TECHNICAL_ISSUE",
    );
    // Never sends a bogus page or category.
    expect(
      supportQueueUrl({
        status: "all",
        category: "NOPE" as never,
        page: 0,
      }),
    ).toBe("/admin/support/tickets?status=all&page=1&limit=20");
  });

  it("counts each tab from the per-status totals", () => {
    const counts = { OPEN: 4, IN_PROGRESS: 2, CLOSED: 10 };
    expect(
      SUPPORT_QUEUE_FILTERS.map((f) => supportFilterCount(f, counts)),
    ).toEqual([6, 4, 2, 10, 16]);
    expect(supportFilterCount("active", undefined)).toBeNull();
  });
});

describe("live chat updates", () => {
  it("adds a reply to the conversation with its new status", () => {
    const next = applySupportMessage(ticket, replyEvent)!;

    expect(next.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(next).toMatchObject({
      status: "IN_PROGRESS",
      messageCount: 2,
      awaitingReply: false,
      lastMessageAt: "2026-12-04T10:05:00.000Z",
      lastMessage: {
        senderRole: "ADMIN",
        preview: "Refunded — sorry about that!",
      },
    });
    // Immutable: the cached ticket is not modified.
    expect(ticket.messages).toHaveLength(1);
  });

  it("applies the admin's own reply once (REST response + socket echo)", () => {
    const once = applySupportMessage(ticket, replyEvent)!;
    const twice = applySupportMessage(once, replyEvent)!;
    expect(twice.messages).toHaveLength(2);
    expect(twice.messageCount).toBe(2);
  });

  it("flags the conversation when the user writes again", () => {
    const answered = applySupportMessage(ticket, replyEvent)!;
    const next = applySupportMessage(answered, {
      ...replyEvent,
      message: {
        ...replyEvent.message,
        id: "m3",
        senderRole: "USER",
        senderName: "Ana",
        content: "Thanks!",
      },
    })!;
    expect(next.awaitingReply).toBe(true);
  });

  it("ignores events of other requests and an empty cache", () => {
    expect(applySupportMessage(ticket, { ...replyEvent, ticketId: "t2" })).toBe(
      ticket,
    );
    expect(applySupportMessage(undefined, replyEvent)).toBeUndefined();
  });

  it("closes and reopens", () => {
    const closedEvent: SupportTicketUpdatedEvent = {
      ticketId: "t1",
      number: 42,
      userId: "u1",
      status: "CLOSED",
      assignedAdminId: null,
      updatedAt: "2026-12-04T12:00:00.000Z",
    };
    const closed = applySupportTicketUpdate(ticket, closedEvent)!;
    expect(closed).toMatchObject({
      status: "CLOSED",
      closedAt: "2026-12-04T12:00:00.000Z",
      awaitingReply: false,
    });

    const reopened = applySupportTicketUpdate(closed, {
      ...closedEvent,
      status: "IN_PROGRESS",
    })!;
    expect(reopened).toMatchObject({
      status: "IN_PROGRESS",
      closedAt: null,
      // The user wrote last: waiting for an answer again.
      awaitingReply: true,
    });
  });

  it("keeps the assignee's details when it doesn't change", () => {
    const assigned = {
      ...ticket,
      assignedAdmin: { id: "a1", name: "Laura", email: "laura@x.com" },
    };
    const next = applySupportTicketUpdate(assigned, {
      ticketId: "t1",
      number: 42,
      userId: "u1",
      status: "IN_PROGRESS",
      assignedAdminId: "a1",
      updatedAt: "2026-12-04T12:00:00.000Z",
    })!;
    expect(next.assignedAdmin).toEqual(assigned.assignedAdmin);
  });
});
