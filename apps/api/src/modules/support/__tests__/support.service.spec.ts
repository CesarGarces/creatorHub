import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictException, Logger, NotFoundException } from "@nestjs/common";

vi.mock("@creator-hub/database", async (importOriginal) => {
  const { prismaMock } = await import("../../../__tests__/helpers/prisma-mock");
  return { ...(await importOriginal<object>()), prisma: prismaMock };
});

import {
  prismaMock,
  resetPrismaMock,
} from "../../../__tests__/helpers/prisma-mock";
import { SupportService } from "../support.service";

const T0 = new Date("2026-12-04T10:00:00.000Z");
const T1 = new Date("2026-12-04T10:05:00.000Z");

function messageRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "m1",
    ticketId: "t1",
    senderId: "u1",
    senderRole: "USER",
    content: "My payment failed",
    createdAt: T0,
    sender: { name: "Ana" },
    ...overrides,
  };
}

function ticketRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "t1",
    number: 42,
    userId: "u1",
    category: "PAYMENTS_CREDITS",
    status: "OPEN",
    assignedAdminId: null,
    adminsNotifiedAt: null,
    lastMessageAt: T0,
    closedAt: null,
    createdAt: T0,
    updatedAt: T0,
    messages: [messageRow()],
    _count: { messages: 1 },
    user: { id: "u1", name: "Ana", email: "ana@example.com" },
    assignedAdmin: null,
    ...overrides,
  };
}

function setup() {
  const publisher = { publish: vi.fn().mockResolvedValue(undefined) };
  const service = new SupportService(publisher as never);
  return { service, publisher };
}

beforeEach(() => {
  resetPrismaMock();
  vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
});

describe("createTicket (user picks a category and writes)", () => {
  it("saves the ticket with the first message and announces it over Redis", async () => {
    const { service, publisher } = setup();
    prismaMock.supportTicket.count.mockResolvedValue(0);
    prismaMock.supportTicket.create.mockResolvedValue(ticketRow());

    const ticket = await service.createTicket("u1", {
      category: "PAYMENTS_CREDITS",
      message: "  My payment failed  ",
    });

    expect(prismaMock.supportTicket.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          userId: "u1",
          category: "PAYMENTS_CREDITS",
          messages: {
            create: {
              senderId: "u1",
              senderRole: "USER",
              content: "My payment failed",
            },
          },
        },
      }),
    );
    expect(publisher.publish).toHaveBeenCalledWith("support.ticket.created", {
      ticketId: "t1",
      number: 42,
      category: "PAYMENTS_CREDITS",
      userId: "u1",
      userName: "Ana",
      userEmail: "ana@example.com",
      preview: "My payment failed",
      createdAt: T0.toISOString(),
    });
    expect(ticket).toMatchObject({
      id: "t1",
      supportId: "SUP-0042",
      status: "OPEN",
      awaitingReply: true,
      messageCount: 1,
      messages: [
        {
          id: "m1",
          senderRole: "USER",
          senderName: "Ana",
          content: "My payment failed",
          createdAt: T0.toISOString(),
        },
      ],
    });
  });

  it("refuses a new request when the user already has the maximum open", async () => {
    const { service, publisher } = setup();
    prismaMock.supportTicket.count.mockResolvedValue(3);

    await expect(
      service.createTicket("u1", {
        category: "PLATFORM_USAGE",
        message: "How do I export?",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.supportTicket.count).toHaveBeenCalledWith({
      where: { userId: "u1", status: { in: ["OPEN", "IN_PROGRESS"] } },
    });
    expect(prismaMock.supportTicket.create).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it("still returns the saved ticket when Redis is down", async () => {
    const { service, publisher } = setup();
    prismaMock.supportTicket.count.mockResolvedValue(0);
    prismaMock.supportTicket.create.mockResolvedValue(ticketRow());
    publisher.publish.mockRejectedValue(new Error("ECONNREFUSED"));

    const ticket = await service.createTicket("u1", {
      category: "TECHNICAL_ISSUE",
      message: "The editor crashes",
    });

    expect(ticket.id).toBe("t1");
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      "Failed to publish support.ticket.created",
      expect.objectContaining({ ticketId: "t1" }),
    );
  });
});

describe("user reads and writes (own requests only)", () => {
  it("lists the user's requests with the last message and who wrote last", async () => {
    const { service } = setup();
    prismaMock.supportTicket.findMany.mockResolvedValue([
      ticketRow({
        status: "IN_PROGRESS",
        messages: [
          messageRow({
            senderRole: "ADMIN",
            content: "We refunded it",
            sender: { name: "Laura" },
          }),
        ],
        _count: { messages: 2 },
      }),
    ]);

    const [ticket] = await service.listUserTickets("u1");

    expect(prismaMock.supportTicket.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "u1" },
        orderBy: { lastMessageAt: "desc" },
      }),
    );
    expect(ticket).toMatchObject({
      supportId: "SUP-0042",
      messageCount: 2,
      awaitingReply: false,
      lastMessage: { senderRole: "ADMIN", preview: "We refunded it" },
    });
  });

  it("loads one conversation in chronological order, scoped to its owner", async () => {
    const { service } = setup();
    prismaMock.supportTicket.findFirst.mockResolvedValue(
      ticketRow({
        messages: [
          messageRow(),
          messageRow({
            id: "m2",
            senderRole: "ADMIN",
            senderId: "a1",
            content: "Looking into it",
            sender: { name: "Laura" },
            createdAt: T1,
          }),
        ],
        _count: { messages: 2 },
      }),
    );

    const ticket = await service.getUserTicket("u1", "t1");

    expect(prismaMock.supportTicket.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "t1", userId: "u1" } }),
    );
    expect(ticket.messages.map((m) => [m.senderRole, m.senderName])).toEqual([
      ["USER", "Ana"],
      ["ADMIN", "Laura"],
    ]);
    expect(ticket.lastMessage?.preview).toBe("Looking into it");
    expect(ticket.awaitingReply).toBe(false);
  });

  it("answers 'not found' for another user's request", async () => {
    const { service } = setup();
    prismaMock.supportTicket.findFirst.mockResolvedValue(null);

    await expect(service.getUserTicket("u2", "t1")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.addUserMessage("u2", "t1", "hello"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("adds the user's message, bumps the conversation and pushes it", async () => {
    const { service, publisher } = setup();
    prismaMock.supportTicket.findFirst.mockResolvedValue({
      id: "t1",
      status: "IN_PROGRESS",
    });
    prismaMock.supportMessage.create.mockResolvedValue(
      messageRow({ id: "m3", content: "Thanks!", createdAt: T1 }),
    );
    prismaMock.supportTicket.update.mockResolvedValue(
      ticketRow({ status: "IN_PROGRESS", lastMessageAt: T1 }),
    );

    const message = await service.addUserMessage("u1", "t1", " Thanks! ");

    expect(prismaMock.supportMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          ticketId: "t1",
          senderId: "u1",
          senderRole: "USER",
          content: "Thanks!",
        },
      }),
    );
    const update = prismaMock.supportTicket.update.mock.calls[0]![0];
    expect(update.where).toEqual({ id: "t1" });
    expect(update.data.lastMessageAt).toBeInstanceOf(Date);
    // A user message never changes status or assignee.
    expect(Object.keys(update.data)).toEqual(["lastMessageAt"]);

    expect(message).toMatchObject({ id: "m3", content: "Thanks!" });
    expect(publisher.publish).toHaveBeenCalledTimes(1);
    expect(publisher.publish).toHaveBeenCalledWith("support.message.created", {
      ticketId: "t1",
      number: 42,
      userId: "u1",
      status: "IN_PROGRESS",
      message,
    });
  });

  it("refuses messages on a closed request", async () => {
    const { service } = setup();
    prismaMock.supportTicket.findFirst.mockResolvedValue({
      id: "t1",
      status: "CLOSED",
    });

    await expect(
      service.addUserMessage("u1", "t1", "hello?"),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.supportMessage.create).not.toHaveBeenCalled();
  });
});

describe("admin queue", () => {
  function stubQueue(rows: unknown[] = [ticketRow()]) {
    prismaMock.supportTicket.count.mockResolvedValue(rows.length);
    prismaMock.supportTicket.findMany.mockResolvedValue(rows);
    prismaMock.supportTicket.groupBy.mockResolvedValue([
      { status: "OPEN", _count: { _all: 4 } },
      { status: "CLOSED", _count: { _all: 9 } },
    ]);
  }

  it("shows active requests oldest first, with the user, support ID and counts", async () => {
    const { service } = setup();
    stubQueue();

    const page = await service.listQueue({});

    const query = prismaMock.supportTicket.findMany.mock.calls[0]![0];
    expect(query.where).toEqual({ status: { in: ["OPEN", "IN_PROGRESS"] } });
    expect(query.orderBy).toEqual({ createdAt: "asc" });
    expect(query.skip).toBe(0);
    expect(query.take).toBe(20);
    expect(page.counts).toEqual({ OPEN: 4, IN_PROGRESS: 0, CLOSED: 9 });
    expect(page.meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
    expect(page.data[0]).toMatchObject({
      supportId: "SUP-0042",
      category: "PAYMENTS_CREDITS",
      user: { id: "u1", email: "ana@example.com" },
      assignedAdmin: null,
      awaitingReply: true,
    });
  });

  it("filters by status and category; closed requests newest first", async () => {
    const { service } = setup();
    stubQueue([]);

    await service.listQueue({
      status: "CLOSED",
      category: "TECHNICAL_ISSUE",
      page: 3,
      limit: 10,
    });

    const query = prismaMock.supportTicket.findMany.mock.calls[0]![0];
    expect(query.where).toEqual({
      category: "TECHNICAL_ISSUE",
      status: "CLOSED",
    });
    expect(query.orderBy).toEqual({ lastMessageAt: "desc" });
    expect(query.skip).toBe(20);
    expect(query.take).toBe(10);
    expect(prismaMock.supportTicket.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { category: "TECHNICAL_ISSUE" } }),
    );
  });

  it("'all' lists every status", async () => {
    const { service } = setup();
    stubQueue([]);
    await service.listQueue({ status: "all" });
    expect(prismaMock.supportTicket.findMany.mock.calls[0]![0].where).toEqual(
      {},
    );
  });

  it("opens a conversation with the user's details", async () => {
    const { service } = setup();
    prismaMock.supportTicket.findUnique.mockResolvedValue(ticketRow());

    const ticket = await service.getTicketForAdmin("t1");

    expect(ticket.user.email).toBe("ana@example.com");
    expect(ticket.messages).toHaveLength(1);
  });

  it("answers 'not found' for an unknown request", async () => {
    const { service } = setup();
    prismaMock.supportTicket.findUnique.mockResolvedValue(null);
    await expect(service.getTicketForAdmin("nope")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe("admin replies and status", () => {
  function stubReply(ticket: Record<string, unknown>) {
    prismaMock.supportTicket.findUnique.mockResolvedValue(ticket);
    prismaMock.supportMessage.create.mockResolvedValue(
      messageRow({
        id: "m9",
        senderId: "a1",
        senderRole: "ADMIN",
        content: "Refund issued",
        sender: { name: "Laura" },
      }),
    );
  }

  it("the first answer takes the request (OPEN → IN_PROGRESS, assigned)", async () => {
    const { service, publisher } = setup();
    stubReply({ id: "t1", status: "OPEN", assignedAdminId: null });
    prismaMock.supportTicket.update.mockResolvedValue(
      ticketRow({
        status: "IN_PROGRESS",
        assignedAdminId: "a1",
        updatedAt: T1,
      }),
    );

    const message = await service.addAdminMessage("a1", "t1", "Refund issued");

    const update = prismaMock.supportTicket.update.mock.calls[0]![0];
    expect(update.data).toMatchObject({
      status: "IN_PROGRESS",
      assignedAdminId: "a1",
    });
    expect(message).toMatchObject({ senderRole: "ADMIN", senderName: "Laura" });
    expect(publisher.publish.mock.calls.map((c) => c[0])).toEqual([
      "support.message.created",
      "support.ticket.updated",
    ]);
    expect(publisher.publish.mock.calls[1]![1]).toEqual({
      ticketId: "t1",
      number: 42,
      userId: "u1",
      status: "IN_PROGRESS",
      assignedAdminId: "a1",
      updatedAt: T1.toISOString(),
    });
  });

  it("later answers keep the status and the first admin", async () => {
    const { service, publisher } = setup();
    stubReply({ id: "t1", status: "IN_PROGRESS", assignedAdminId: "a1" });
    prismaMock.supportTicket.update.mockResolvedValue(
      ticketRow({ status: "IN_PROGRESS", assignedAdminId: "a1" }),
    );

    await service.addAdminMessage("a2", "t1", "Following up");

    const update = prismaMock.supportTicket.update.mock.calls[0]![0];
    expect(Object.keys(update.data)).toEqual(["lastMessageAt"]);
    expect(publisher.publish.mock.calls.map((c) => c[0])).toEqual([
      "support.message.created",
    ]);
  });

  it("can't answer a closed request (reopen first)", async () => {
    const { service } = setup();
    prismaMock.supportTicket.findUnique.mockResolvedValue({
      id: "t1",
      status: "CLOSED",
      assignedAdminId: "a1",
    });
    await expect(
      service.addAdminMessage("a1", "t1", "hi"),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("closes a request (closedAt) and tells the user and admins", async () => {
    const { service, publisher } = setup();
    prismaMock.supportTicket.findUnique.mockResolvedValue(
      ticketRow({ status: "IN_PROGRESS" }),
    );
    prismaMock.supportTicket.update.mockResolvedValue(
      ticketRow({ status: "CLOSED", closedAt: T1, updatedAt: T1 }),
    );

    const ticket = await service.setStatus("t1", "CLOSED");

    const update = prismaMock.supportTicket.update.mock.calls[0]![0];
    expect(update.data.status).toBe("CLOSED");
    expect(update.data.closedAt).toBeInstanceOf(Date);
    expect(ticket).toMatchObject({
      status: "CLOSED",
      closedAt: T1.toISOString(),
      awaitingReply: false,
    });
    expect(publisher.publish).toHaveBeenCalledWith(
      "support.ticket.updated",
      expect.objectContaining({ ticketId: "t1", status: "CLOSED" }),
    );
  });

  it("reopening clears closedAt", async () => {
    const { service } = setup();
    prismaMock.supportTicket.findUnique.mockResolvedValue(
      ticketRow({ status: "CLOSED", closedAt: T1 }),
    );
    prismaMock.supportTicket.update.mockResolvedValue(
      ticketRow({ status: "IN_PROGRESS" }),
    );

    await service.setStatus("t1", "IN_PROGRESS");

    expect(prismaMock.supportTicket.update.mock.calls[0]![0].data).toEqual({
      status: "IN_PROGRESS",
      closedAt: null,
    });
  });

  it("setting the current status again changes and announces nothing", async () => {
    const { service, publisher } = setup();
    prismaMock.supportTicket.findUnique.mockResolvedValue(
      ticketRow({ status: "CLOSED", closedAt: T1 }),
    );

    const ticket = await service.setStatus("t1", "CLOSED");

    expect(ticket.status).toBe("CLOSED");
    expect(prismaMock.supportTicket.update).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });
});
