import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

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

import { useSocketEvents } from "@/hooks/use-socket-events";
import { useCreditsStore } from "@/store/credits.store";

function Harness({ onNew }: { onNew?: (n: unknown) => void }) {
  useSocketEvents({ onNotificationNew: onNew });
  return null;
}

beforeEach(() => {
  fakeSocket.listeners.clear();
  fakeSocket.on.mockClear();
  fakeSocket.off.mockClear();
});

describe("useSocketEvents listeners", () => {
  it("keeps other listeners of the same events (e.g. a voice session's result)", () => {
    const voiceResult = vi.fn();
    fakeSocket.on("stt:result", voiceResult); // useLiveSpeechToText's
    const { unmount } = render(<Harness />);
    expect(fakeSocket.count("stt:result")).toBe(2);

    unmount();

    expect(fakeSocket.count("stt:result")).toBe(1);
    fakeSocket.emit("stt:result", { fullTranscript: "hola" });
    expect(voiceResult).toHaveBeenCalledTimes(1);
  });

  it("does not re-subscribe when the caller passes a new inline callback", () => {
    const { rerender } = render(<Harness onNew={() => {}} />);
    const subscriptions = fakeSocket.on.mock.calls.length;

    rerender(<Harness onNew={() => {}} />);
    rerender(<Harness onNew={() => {}} />);

    expect(fakeSocket.on.mock.calls.length).toBe(subscriptions);
    expect(fakeSocket.off).not.toHaveBeenCalled();
  });

  it("calls the latest notification callback", () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = render(<Harness onNew={first} />);
    rerender(<Harness onNew={latest} />);

    fakeSocket.emit("notification:new", { id: "n1" });

    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledWith({ id: "n1" });
  });

  it("still refreshes the balance after a voice session", () => {
    const fetchBalance = vi.fn(async () => undefined);
    useCreditsStore.setState({ fetchBalance });
    render(<Harness />);
    fakeSocket.emit("stt:result", {});
    expect(fetchBalance).toHaveBeenCalledTimes(1);
  });

  it("says why the mic went off when the credits ran out mid-recording", async () => {
    const { toast } = await import("sonner");
    render(<Harness />);
    fakeSocket.emit("stt:result", { fullTranscript: "hola", credits: 3 });
    expect(toast.error).not.toHaveBeenCalled();
    fakeSocket.emit("stt:result", {
      fullTranscript: "hola",
      credits: 10,
      endedBy: "credit-limit",
    });
    expect(toast.error).toHaveBeenCalledWith(
      "You ran out of credits — the recording stopped",
    );
  });

  describe("support replies", () => {
    const reply = (senderRole: "ADMIN" | "USER") => ({
      ticketId: "t1",
      number: 42,
      userId: "u1",
      status: "IN_PROGRESS",
      message: {
        id: "m2",
        ticketId: "t1",
        senderRole,
        senderName: "Laura",
        content: "We refunded   your\npurchase",
        createdAt: "2026-12-04T10:05:00.000Z",
      },
    });

    it("tells the user support answered, wherever they are in the app", async () => {
      const { toast } = await import("sonner");
      const { navigationState, routerMock } =
        await import("./mocks/next-navigation");
      const { useSupportStore } = await import("@/store/support.store");
      const openTicket = vi.fn(async () => undefined);
      useSupportStore.setState({ openTicket });
      navigationState.pathname = "/tools/content-planner";
      render(<Harness />);

      fakeSocket.emit("support:message", reply("ADMIN"));

      expect(toast.info).toHaveBeenCalledWith(
        "New reply from support on SUP-0042",
        expect.objectContaining({
          description: "We refunded your purchase",
        }),
      );
      const options = vi.mocked(toast.info).mock.calls.at(-1)![1] as {
        action: { label: string; onClick: () => void };
      };
      expect(options.action.label).toBe("Open");
      options.action.onClick();
      expect(openTicket).toHaveBeenCalledWith("t1");
      expect(routerMock.push).toHaveBeenCalledWith("/support");
    });

    it("stays quiet on the Support page (it shows replies itself) and for the user's own messages", async () => {
      const { toast } = await import("sonner");
      const { navigationState } = await import("./mocks/next-navigation");
      vi.mocked(toast.info).mockClear();

      navigationState.pathname = "/dashboard";
      const view = render(<Harness />);
      fakeSocket.emit("support:message", reply("USER"));
      view.unmount();

      navigationState.pathname = "/support";
      render(<Harness />);
      fakeSocket.emit("support:message", reply("ADMIN"));

      expect(toast.info).not.toHaveBeenCalled();
    });
  });
});
