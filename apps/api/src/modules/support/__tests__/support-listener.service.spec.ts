import { beforeEach, describe, expect, it, vi } from "vitest";
import { Logger } from "@nestjs/common";
import { createEventSubscriberMock } from "../../../__tests__/helpers/event-subscriber-mock";
import {
  SupportListenerService,
  SUPPORT_CHANNELS,
} from "../support-listener.service";

vi.mock("@creator-hub/database", () => ({ prisma: {} }));

const created = {
  ticketId: "t1",
  number: 42,
  category: "TECHNICAL_ISSUE",
  userId: "u1",
  userName: "Ana",
  userEmail: "ana@example.com",
  preview: "Upload fails",
  createdAt: "2026-12-04T10:00:00.000Z",
};

const message = {
  ticketId: "t1",
  number: 42,
  userId: "u1",
  status: "IN_PROGRESS",
  message: {
    id: "m2",
    ticketId: "t1",
    senderRole: "ADMIN",
    senderName: "Laura",
    content: "Can you send a screenshot?",
    createdAt: "2026-12-04T10:02:00.000Z",
  },
};

const updated = {
  ticketId: "t1",
  number: 42,
  userId: "u1",
  status: "CLOSED",
  assignedAdminId: "a1",
  updatedAt: "2026-12-04T11:00:00.000Z",
};

function setup() {
  const subscriber = createEventSubscriberMock();
  const gateway = {
    emitToUser: vi.fn(),
    emitToAdmins: vi.fn(),
    emitToUserAndAdmins: vi.fn(),
  };
  const notifier = {
    notifyAdmins: vi.fn().mockResolvedValue({ status: "notified", sent: 2 }),
  };
  const listener = new SupportListenerService(
    subscriber as never,
    gateway as never,
    notifier as never,
  );
  return { subscriber, gateway, notifier, listener };
}

beforeEach(() => {
  vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
});

describe("SupportListenerService", () => {
  it("subscribes once to each support channel and unsubscribes on shutdown", async () => {
    const { subscriber, listener } = setup();

    await listener.onModuleInit();
    expect(subscriber.subscribe.mock.calls.map((c) => c[0])).toEqual([
      "support.ticket.created",
      "support.message.created",
      "support.ticket.updated",
    ]);

    await listener.onModuleDestroy();
    expect(subscriber.unsubscribe.mock.calls.map((c) => c[0])).toEqual([
      ...SUPPORT_CHANNELS,
    ]);
    expect(subscriber.handlers.size).toBe(0);
  });

  it("a new request goes to the admins' screens and to their inboxes", async () => {
    const { subscriber, gateway, notifier, listener } = setup();
    await listener.onModuleInit();

    // JSON round-trip, like Redis delivers it.
    await subscriber.publish(
      "support.ticket.created",
      JSON.parse(JSON.stringify(created)),
    );

    expect(gateway.emitToAdmins).toHaveBeenCalledWith(
      "support:ticket_created",
      created,
    );
    // Never pushed to regular users (it carries the user's email).
    expect(gateway.emitToUser).not.toHaveBeenCalled();
    expect(gateway.emitToUserAndAdmins).not.toHaveBeenCalled();
    expect(notifier.notifyAdmins).toHaveBeenCalledWith(created);
  });

  it("a chat message goes to the ticket's user and to the admins", async () => {
    const { subscriber, gateway, notifier, listener } = setup();
    await listener.onModuleInit();

    await subscriber.publish("support.message.created", message);

    expect(gateway.emitToUserAndAdmins).toHaveBeenCalledWith(
      "u1",
      "support:message",
      message,
    );
    expect(notifier.notifyAdmins).not.toHaveBeenCalled();
  });

  it("a status change goes to the ticket's user and to the admins", async () => {
    const { subscriber, gateway, listener } = setup();
    await listener.onModuleInit();

    await subscriber.publish("support.ticket.updated", updated);

    expect(gateway.emitToUserAndAdmins).toHaveBeenCalledWith(
      "u1",
      "support:ticket_updated",
      updated,
    );
  });

  it("ignores malformed events", async () => {
    const { gateway, notifier, listener } = setup();

    await listener.handleTicketCreated({
      ...created,
      category: "NOPE",
    } as never);
    await listener.handleTicketCreated(undefined as never);
    listener.handleMessageCreated({ ticketId: "t1", userId: "u1" } as never);
    listener.handleTicketUpdated({ ticketId: "t1" } as never);

    expect(gateway.emitToAdmins).not.toHaveBeenCalled();
    expect(gateway.emitToUserAndAdmins).not.toHaveBeenCalled();
    expect(notifier.notifyAdmins).not.toHaveBeenCalled();
  });

  it("never lets an error escape (the Redis subscriber does not await handlers)", async () => {
    const { gateway, notifier, listener } = setup();
    gateway.emitToAdmins.mockImplementation(() => {
      throw new Error("socket server not ready");
    });
    gateway.emitToUserAndAdmins.mockImplementation(() => {
      throw new Error("socket server not ready");
    });
    notifier.notifyAdmins.mockRejectedValue(new Error("db down"));

    await expect(
      listener.handleTicketCreated(created as never),
    ).resolves.toBeUndefined();
    expect(() => listener.handleMessageCreated(message as never)).not.toThrow();
    expect(() => listener.handleTicketUpdated(updated as never)).not.toThrow();
    // The email is still attempted when the WebSocket push fails.
    expect(notifier.notifyAdmins).toHaveBeenCalled();
  });
});
