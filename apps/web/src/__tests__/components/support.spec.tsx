import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type {
  SupportTicketDetail,
  SupportTicketSummary,
} from "@creator-hub/shared-types";

type Handler = (payload?: unknown) => void;

/** A socket with several listeners per event, like socket.io's. */
const fakeSocket = vi.hoisted(() => {
  const listeners = new Map<string, Set<Handler>>();
  return {
    listeners,
    connected: true,
    on: vi.fn((event: string, fn: Handler) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    }),
    off: vi.fn((event: string, fn?: Handler) => {
      if (fn) listeners.get(event)?.delete(fn);
      else listeners.delete(event);
    }),
    connect: () => undefined,
    emit(event: string, payload?: unknown) {
      for (const fn of [...(listeners.get(event) ?? [])]) fn(payload);
    },
    count: (event: string) => listeners.get(event)?.size ?? 0,
  };
});

vi.mock("@/lib/socket", () => ({ connectSocket: () => fakeSocket }));
vi.mock("sonner", () => ({
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
// The page's TopBar (notifications, credits…) is not what's tested here.
vi.mock("@/components/layout/top-bar", () => ({
  TopBar: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

import { toast } from "sonner";
import SupportPage from "@/app/(authed)/support/page";
import { SupportChat } from "@/components/support/support-chat";
import { SupportTicketList } from "@/components/support/support-ticket-list";
import { useSupportStore } from "@/store/support.store";
import { useAuthStore } from "@/store/auth.store";

type SupportState = ReturnType<typeof useSupportStore.getState>;

const actions = {
  fetchTickets: vi.fn(async () => undefined),
  openTicket: vi.fn(async () => undefined),
  sendMessage: vi.fn(),
};

function setSupportState(state: Partial<SupportState>) {
  useSupportStore.setState({ ...actions, ...state });
}

const summary: SupportTicketSummary = {
  id: "t1",
  number: 42,
  supportId: "SUP-0042",
  category: "PAYMENTS_CREDITS",
  status: "IN_PROGRESS",
  createdAt: "2026-12-04T10:00:00.000Z",
  updatedAt: "2026-12-04T10:05:00.000Z",
  lastMessageAt: "2026-12-04T10:05:00.000Z",
  closedAt: null,
  messageCount: 2,
  lastMessage: {
    senderRole: "ADMIN",
    preview: "We refunded it",
    createdAt: "2026-12-04T10:05:00.000Z",
  },
  awaitingReply: false,
};

const ticket: SupportTicketDetail = {
  ...summary,
  messages: [
    {
      id: "m1",
      ticketId: "t1",
      senderRole: "USER",
      senderName: "Ana",
      content: "I was charged twice",
      createdAt: "2026-12-04T10:00:00.000Z",
    },
    {
      id: "m2",
      ticketId: "t1",
      senderRole: "ADMIN",
      senderName: "Laura",
      content: "We refunded it",
      createdAt: "2026-12-04T10:05:00.000Z",
    },
  ],
};

const composer = () =>
  screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;

beforeEach(() => {
  vi.clearAllMocks();
  fakeSocket.listeners.clear();
  useSupportStore.setState(useSupportStore.getInitialState(), true);
  setSupportState({});
  useAuthStore.setState({
    user: { id: "u1", email: "ana@x.com", name: "Ana Creator", role: "USER" },
  } as never);
});

describe("new request: How can we help you?", () => {
  it("greets the user and offers the three categories", () => {
    render(<SupportChat />);

    expect(screen.getByText("Hi Ana! How can we help you?")).toBeTruthy();
    const options = within(
      screen.getByRole("group", {
        name: "Choose what your question is about:",
      }),
    ).getAllByRole("button");
    expect(options.map((o) => o.textContent)).toEqual([
      "1. Platform usage inquiriesHow tools, features or your account work",
      "2. Payment and credit-related issuesPurchases, credits, plans and billing",
      "3. Platform bugs or technical problemsErrors, crashes or something not working",
    ]);
    // Writing starts once a category is picked.
    expect(composer().disabled).toBe(true);
  });

  it("picking a category starts the chat", () => {
    render(<SupportChat />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /Platform bugs or technical problems/,
      }),
    );

    expect(useSupportStore.getState().draftCategory).toBe("TECHNICAL_ISSUE");
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByText(/Tell us what's going on/)).toBeTruthy();
    expect(composer().disabled).toBe(false);
    expect(composer().placeholder).toBe("Describe your question or problem…");

    fireEvent.click(screen.getByRole("button", { name: "Change topic" }));
    expect(useSupportStore.getState().draftCategory).toBeNull();
  });

  it("sends the first message and confirms the support ID", async () => {
    actions.sendMessage.mockResolvedValue({ ...ticket, supportId: "SUP-0042" });
    setSupportState({ draftCategory: "PAYMENTS_CREDITS" });
    render(<SupportChat />);

    fireEvent.change(composer(), { target: { value: "I was charged twice" } });
    await act(async () => {
      fireEvent.keyDown(composer(), { key: "Enter" });
    });

    expect(actions.sendMessage).toHaveBeenCalledWith("I was charged twice");
    expect(toast.success).toHaveBeenCalledWith(
      "Request SUP-0042 sent. We'll reply in this chat.",
    );
    expect(composer().value).toBe("");
  });

  it("keeps the text and shows why when sending fails", async () => {
    actions.sendMessage.mockImplementation(async () => {
      useSupportStore.setState({ error: "Too many attempts." });
      return false;
    });
    setSupportState({ draftCategory: "PLATFORM_USAGE" });
    render(<SupportChat />);

    fireEvent.change(composer(), { target: { value: "How do I export?" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });

    expect(toast.error).toHaveBeenCalledWith("Too many attempts.");
    expect(composer().value).toBe("How do I export?");
  });

  it("Shift+Enter adds a new line instead of sending", () => {
    setSupportState({ draftCategory: "PLATFORM_USAGE" });
    render(<SupportChat />);
    fireEvent.change(composer(), { target: { value: "Line 1" } });
    fireEvent.keyDown(composer(), { key: "Enter", shiftKey: true });
    expect(actions.sendMessage).not.toHaveBeenCalled();
  });
});

describe("a request's conversation", () => {
  it("shows the support ID, category, status and both sides of the chat", () => {
    setSupportState({ activeTicketId: "t1", activeTicket: ticket });
    render(<SupportChat />);

    expect(screen.getByText("SUP-0042")).toBeTruthy();
    expect(
      screen.getAllByText("Payment and credit-related issues").length,
    ).toBe(2);
    expect(screen.getByText("In progress")).toBeTruthy();
    expect(screen.getByText("I was charged twice")).toBeTruthy();
    expect(screen.getByText("We refunded it")).toBeTruthy();
    expect(screen.getByText(/^Laura · /)).toBeTruthy();
    expect(screen.getByText("An agent is helping you.")).toBeTruthy();
    expect(screen.getByRole("log")).toBeTruthy();
  });

  it("tells the user their request is waiting in the queue", () => {
    setSupportState({
      activeTicketId: "t1",
      activeTicket: {
        ...ticket,
        status: "OPEN",
        messages: [ticket.messages[0]!],
      },
    });
    render(<SupportChat />);
    expect(screen.getByText("Waiting for an agent")).toBeTruthy();
    expect(screen.getByText(/Your request is in the queue/)).toBeTruthy();
  });

  it("a closed request can't be answered; it offers a new one", () => {
    const startNewRequest = vi.fn();
    setSupportState({
      activeTicketId: "t1",
      activeTicket: { ...ticket, status: "CLOSED" },
      startNewRequest,
    });
    render(<SupportChat />);

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText(/This request is closed/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New request" }));
    expect(startNewRequest).toHaveBeenCalled();
  });

  it("shows a placeholder while the conversation loads", () => {
    setSupportState({ activeTicketId: "t1", isLoadingTicket: true });
    render(<SupportChat />);
    expect(screen.queryByRole("log")).toBeNull();
  });
});

describe("SupportTicketList", () => {
  it("lists requests with support ID, category, status and last message", () => {
    const onOpen = vi.fn();
    setSupportState({ tickets: [summary], hasLoadedTickets: true });
    render(<SupportTicketList onNewRequest={vi.fn()} onOpen={onOpen} />);

    const row = screen.getByRole("button", { name: /SUP-0042/ });
    expect(row.textContent).toContain("Payment and credit-related issues");
    expect(row.textContent).toContain("In progress");
    expect(row.textContent).toContain("Creator Hub Support: We refunded it");
    fireEvent.click(row);
    expect(onOpen).toHaveBeenCalledWith("t1");
  });

  it("says when there are no requests yet", () => {
    setSupportState({ tickets: [], hasLoadedTickets: true });
    render(<SupportTicketList onNewRequest={vi.fn()} onOpen={vi.fn()} />);
    expect(screen.getByText("You haven't contacted support yet.")).toBeTruthy();
  });
});

describe("Support page", () => {
  it("loads the requests and starts with the new request chat when there are none", async () => {
    setSupportState({ hasLoadedTickets: true, tickets: [] });
    await act(async () => {
      render(<SupportPage />);
    });

    expect(
      screen.getByRole("heading", { level: 1, name: "Support" }),
    ).toBeTruthy();
    expect(actions.fetchTickets).toHaveBeenCalled();
    expect(screen.getByText("Hi Ana! How can we help you?")).toBeTruthy();
  });

  it("applies live replies and announces ones for other requests", async () => {
    setSupportState({ hasLoadedTickets: true, tickets: [summary] });
    await act(async () => {
      render(<SupportPage />);
    });
    expect(fakeSocket.count("support:message")).toBe(1);

    const reply = {
      ticketId: "t1",
      number: 42,
      userId: "u1",
      status: "IN_PROGRESS",
      message: {
        id: "m9",
        ticketId: "t1",
        senderRole: "ADMIN",
        senderName: "Laura",
        content: "Anything else?",
        createdAt: "2026-12-04T11:00:00.000Z",
      },
    };
    act(() => fakeSocket.emit("support:message", reply));

    expect(useSupportStore.getState().tickets[0]?.lastMessage?.preview).toBe(
      "Anything else?",
    );
    expect(toast.info).toHaveBeenCalledWith(
      "New reply from support on SUP-0042",
      expect.objectContaining({ action: expect.any(Object) }),
    );

    // Not announced when that conversation is on screen.
    vi.mocked(toast.info).mockClear();
    useSupportStore.setState({ activeTicketId: "t1", activeTicket: ticket });
    act(() =>
      fakeSocket.emit("support:message", {
        ...reply,
        message: { ...reply.message, id: "m10" },
      }),
    );
    expect(toast.info).not.toHaveBeenCalled();
    expect(useSupportStore.getState().activeTicket?.messages.at(-1)?.id).toBe(
      "m10",
    );
  });

  it("reflects status changes and removes only its own listeners on leave", async () => {
    const other = vi.fn();
    fakeSocket.on("support:ticket_updated", other);
    setSupportState({ hasLoadedTickets: true, tickets: [summary] });
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(<SupportPage />);
    });

    act(() =>
      fakeSocket.emit("support:ticket_updated", {
        ticketId: "t1",
        number: 42,
        userId: "u1",
        status: "CLOSED",
        assignedAdminId: "a1",
        updatedAt: "2026-12-04T12:00:00.000Z",
      }),
    );
    expect(useSupportStore.getState().tickets[0]?.status).toBe("CLOSED");
    expect(toast.info).toHaveBeenCalledWith("Support closed request SUP-0042");

    view.unmount();
    expect(fakeSocket.count("support:message")).toBe(0);
    expect(fakeSocket.count("support:ticket_updated")).toBe(1);
  });
});
