import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

import api from "@/lib/api";
import { useSupportStore } from "@/store/support.store";
import type {
  SupportMessageView,
  SupportTicketDetail,
  SupportTicketSummary,
} from "@creator-hub/shared-types";

const apiMock = vi.mocked(api);
const store = () => useSupportStore.getState();

function summary(
  overrides: Partial<SupportTicketSummary> = {},
): SupportTicketSummary {
  return {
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
      preview: "My payment failed",
      createdAt: "2026-12-04T10:00:00.000Z",
    },
    awaitingReply: true,
    ...overrides,
  };
}

function message(
  overrides: Partial<SupportMessageView> = {},
): SupportMessageView {
  return {
    id: "m1",
    ticketId: "t1",
    senderRole: "USER",
    senderName: "Ana",
    content: "My payment failed",
    createdAt: "2026-12-04T10:00:00.000Z",
    ...overrides,
  };
}

function detail(
  overrides: Partial<SupportTicketDetail> = {},
): SupportTicketDetail {
  return { ...summary(), messages: [message()], ...overrides };
}

const adminReply = message({
  id: "m2",
  senderRole: "ADMIN",
  senderName: "Laura",
  content: "We're on it",
  createdAt: "2026-12-04T10:05:00.000Z",
});

beforeEach(() => {
  vi.resetAllMocks();
  useSupportStore.setState(useSupportStore.getInitialState(), true);
});

describe("loading requests", () => {
  it("lists the user's requests", async () => {
    apiMock.get.mockResolvedValue({ success: true, data: [summary()] });

    await store().fetchTickets();

    expect(apiMock.get).toHaveBeenCalledWith("/support/tickets");
    expect(store().tickets).toHaveLength(1);
    expect(store().hasLoadedTickets).toBe(true);
    expect(store().isLoadingTickets).toBe(false);
  });

  it("keeps a readable error when loading fails", async () => {
    apiMock.get.mockRejectedValue(new Error(""));
    await store().fetchTickets();
    expect(store().error).toBe("We couldn't load your support requests.");
    expect(store().hasLoadedTickets).toBe(false);
  });

  it("opens a conversation", async () => {
    apiMock.get.mockResolvedValue({ success: true, data: detail() });

    await store().openTicket("t1");

    expect(apiMock.get).toHaveBeenCalledWith("/support/tickets/t1");
    expect(store().activeTicketId).toBe("t1");
    expect(store().activeTicket?.messages).toHaveLength(1);
    expect(store().isLoadingTicket).toBe(false);
  });

  it("ignores a slow response for a conversation that is no longer open", async () => {
    let resolve!: (v: unknown) => void;
    apiMock.get.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const slow = store().openTicket("t1");
    store().startNewRequest();

    resolve({ success: true, data: detail() });
    await slow;

    expect(store().activeTicketId).toBeNull();
    expect(store().activeTicket).toBeNull();
  });
});

describe("new request: category first, then the first message", () => {
  it("does nothing until a category is picked", async () => {
    expect(await store().sendMessage("Help")).toBe(false);
    expect(apiMock.post).not.toHaveBeenCalled();
  });

  it("creates the request with the category and opens it", async () => {
    const created = detail({ id: "t9", number: 9, supportId: "SUP-0009" });
    apiMock.post.mockResolvedValue({ success: true, data: created });
    useSupportStore.setState({ tickets: [summary()] });

    store().pickCategory("TECHNICAL_ISSUE");
    const result = await store().sendMessage("  The export is stuck  ");

    expect(apiMock.post).toHaveBeenCalledWith("/support/tickets", {
      category: "TECHNICAL_ISSUE",
      message: "The export is stuck",
    });
    expect(result).toEqual(created);
    expect(store()).toMatchObject({
      activeTicketId: "t9",
      draftCategory: null,
      isSending: false,
    });
    expect(store().tickets.map((t) => t.id)).toEqual(["t9", "t1"]);
  });

  it("explains why a request was refused (too many open)", async () => {
    apiMock.post.mockRejectedValue(
      new Error(
        "You already have 3 open support requests. Please continue in one of them.",
      ),
    );
    store().pickCategory("PLATFORM_USAGE");

    expect(await store().sendMessage("Hi")).toBe(false);
    expect(store().error).toBe(
      "You already have 3 open requests. Please continue in one of them.",
    );
    // The category stays picked: nothing typed is lost.
    expect(store().draftCategory).toBe("PLATFORM_USAGE");
  });

  it("ignores blank messages and double submits", async () => {
    store().pickCategory("PLATFORM_USAGE");
    expect(await store().sendMessage("   ")).toBe(false);
    useSupportStore.setState({ isSending: true });
    expect(await store().sendMessage("Hello")).toBe(false);
    expect(apiMock.post).not.toHaveBeenCalled();
  });
});

describe("chatting in an open request", () => {
  beforeEach(() => {
    useSupportStore.setState({
      tickets: [summary()],
      activeTicketId: "t1",
      activeTicket: detail(),
    });
  });

  it("sends and shows the user's message once (it also arrives over the socket)", async () => {
    const sent = message({
      id: "m3",
      content: "Any news?",
      createdAt: "2026-12-04T10:10:00.000Z",
    });
    apiMock.post.mockResolvedValue({ success: true, data: sent });

    expect(await store().sendMessage("Any news?")).toBe(true);
    expect(apiMock.post).toHaveBeenCalledWith("/support/tickets/t1/messages", {
      content: "Any news?",
    });
    store().applyMessageEvent({
      ticketId: "t1",
      status: "OPEN",
      message: sent,
    });

    expect(store().activeTicket?.messages.map((m) => m.id)).toEqual([
      "m1",
      "m3",
    ]);
    expect(store().activeTicket?.messageCount).toBe(2);
    expect(store().tickets[0]).toMatchObject({
      messageCount: 2,
      awaitingReply: true,
      lastMessage: { preview: "Any news?" },
    });
  });

  it("shows an admin's reply live and updates the list", () => {
    store().applyMessageEvent({
      ticketId: "t1",
      status: "IN_PROGRESS",
      message: adminReply,
    });

    expect(store().activeTicket).toMatchObject({
      status: "IN_PROGRESS",
      awaitingReply: false,
    });
    expect(store().activeTicket?.messages.at(-1)).toEqual(adminReply);
    expect(store().tickets[0]).toMatchObject({
      status: "IN_PROGRESS",
      lastMessage: { senderRole: "ADMIN", preview: "We're on it" },
    });
  });

  it("moves a request with a new reply to the top of the list", () => {
    useSupportStore.setState({
      tickets: [
        summary({ id: "t2", lastMessageAt: "2026-12-04T11:00:00.000Z" }),
        summary(),
      ],
    });

    store().applyMessageEvent({
      ticketId: "t1",
      status: "IN_PROGRESS",
      message: { ...adminReply, createdAt: "2026-12-04T12:00:00.000Z" },
    });

    expect(store().tickets.map((t) => t.id)).toEqual(["t1", "t2"]);
  });

  it("marks the request closed when support closes it", () => {
    store().applyTicketUpdate({
      ticketId: "t1",
      number: 42,
      userId: "u1",
      status: "CLOSED",
      assignedAdminId: "a1",
      updatedAt: "2026-12-04T12:00:00.000Z",
    });

    expect(store().activeTicket).toMatchObject({
      status: "CLOSED",
      closedAt: "2026-12-04T12:00:00.000Z",
      awaitingReply: false,
    });
    expect(store().tickets[0]?.status).toBe("CLOSED");
  });

  it("keeps the text when sending fails", async () => {
    apiMock.post.mockRejectedValue(
      new Error(
        "This support request is closed. Start a new one to keep chatting.",
      ),
    );

    expect(await store().sendMessage("Hello?")).toBe(false);
    expect(store().error).toBe(
      "This request is closed. Start a new one to keep chatting.",
    );
  });

  it("ignores events of other users' requests it doesn't know", () => {
    const before = store().tickets;
    store().applyMessageEvent({
      ticketId: "unknown",
      status: "OPEN",
      message: message({ id: "x", ticketId: "unknown" }),
    });
    expect(store().tickets).toEqual(before);
    expect(store().activeTicket?.messages).toHaveLength(1);
  });
});
