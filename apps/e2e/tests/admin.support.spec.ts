import { expect, test } from "@playwright/test";
import { mockApi, type MockHandler } from "../fixtures/api-mock";
import { expectAccessible } from "../fixtures/a11y";
import { liveSocket } from "../fixtures/live-socket";
import {
  ADMIN_SUPPORT_TICKET,
  ADMIN_SUPPORT_TICKETS,
  adminApiRoutes,
  signInAdmin,
  supportQueuePage,
} from "../fixtures/admin-data";

/** A tiny in-memory support backend for one request (SUP-0042). */
function supportRoutes() {
  let ticket = structuredClone(ADMIN_SUPPORT_TICKET);
  let queue = structuredClone(ADMIN_SUPPORT_TICKETS);
  const reply: MockHandler = ({ body }) => {
    const message = {
      id: `sm-${ticket.messages.length + 1}`,
      ticketId: ticket.id,
      senderRole: "ADMIN",
      senderName: "Laura",
      content: (body as { content: string }).content,
      createdAt: new Date().toISOString(),
    };
    ticket = {
      ...ticket,
      status: "IN_PROGRESS",
      awaitingReply: false,
      messages: [...ticket.messages, message],
    };
    return message;
  };
  const setStatus: MockHandler = ({ body }) => {
    ticket = { ...ticket, status: (body as { status: string }).status };
    return ticket;
  };
  return {
    routes: {
      ...adminApiRoutes(),
      "GET /admin/support/tickets": () => supportQueuePage(queue),
      "GET /admin/support/tickets/st-1": () => ticket,
      "POST /admin/support/tickets/st-1/messages": reply,
      "PUT /admin/support/tickets/st-1/status": setStatus,
    },
    addToQueue: (entry: (typeof queue)[number]) => {
      queue = [...queue, entry];
    },
  };
}

test.describe("admin panel · Support", () => {
  test("opens a request from the queue by its support ID and chats with the user", async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    const backend = supportRoutes();
    const api = await mockApi(context, backend.routes, baseURL!);
    const socket = await liveSocket(context, baseURL!);
    await signInAdmin(context, baseURL!);

    // The queue: support ID + category, oldest first, the user waiting.
    await page.goto("/support");
    await expect(
      page.getByRole("heading", { level: 1, name: "Support" }),
    ).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: "SUP-0042" });
    await expect(row).toContainText("Payment and credit-related issues");
    await expect(row).toContainText("Ana Creator");
    await expect(row).toContainText("Awaiting reply");
    await expect(
      page.getByRole("row").filter({ hasText: "SUP-0043" }),
    ).toContainText("Platform bugs or technical problems");
    await expect(
      page.getByRole("tab", { name: /Waiting & in progress/ }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Live")).toBeVisible();
    await expectAccessible(page, testInfo, "support queue");

    // Click the support ID → the chat with that user.
    await page.getByRole("link", { name: "Open the chat of SUP-0042" }).click();
    await expect(page).toHaveURL(/\/support\/st-1$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "SUP-0042" }),
    ).toBeVisible();
    await expect(page.getByText("Waiting", { exact: true })).toBeVisible();
    const log = page.getByRole("log");
    await expect(log).toContainText("my balance still shows 40");

    // Answer (Enter sends).
    const reply = page.getByRole("textbox", { name: "Reply" });
    await reply.fill("Hi Ana, I can see the payment. Adding the credits now.");
    await reply.press("Enter");
    await expect
      .poll(() => api.calls("POST", "/admin/support/tickets/st-1/messages"))
      .toHaveLength(1);
    expect(
      api.calls("POST", "/admin/support/tickets/st-1/messages")[0]?.body,
    ).toEqual({
      content: "Hi Ana, I can see the payment. Adding the credits now.",
    });
    await expect(log).toContainText("Adding the credits now.");
    await expect(reply).toHaveValue("");
    // The first answer takes the request.
    await expect(page.getByText("In progress", { exact: true })).toBeVisible();

    // The user answers back — live, no reload.
    await expect.poll(socket.isConnected).toBe(true);
    socket.emit("support:message", {
      ticketId: "st-1",
      number: 42,
      userId: "u1",
      status: "IN_PROGRESS",
      message: {
        id: "sm-live",
        ticketId: "st-1",
        senderRole: "USER",
        senderName: "Ana Creator",
        content: "Got them, thank you!",
        createdAt: new Date().toISOString(),
      },
    });
    await expect(log).toContainText("Got them, thank you!");
    await expectAccessible(page, testInfo, "support chat");

    // Resolved: close it.
    await page.getByRole("button", { name: "Close request" }).click();
    await expect
      .poll(() => api.calls("PUT", "/admin/support/tickets/st-1/status"))
      .toHaveLength(1);
    expect(
      api.calls("PUT", "/admin/support/tickets/st-1/status")[0]?.body,
    ).toEqual({ status: "CLOSED" });
    await expect(
      page.getByText("This request is closed. Reopen it to reply."),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Reply" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  });

  test("a new request appears in the queue live and is announced elsewhere in the panel", async ({
    page,
    context,
    baseURL,
  }) => {
    const backend = supportRoutes();
    await mockApi(context, backend.routes, baseURL!);
    const socket = await liveSocket(context, baseURL!);
    await signInAdmin(context, baseURL!);

    const created = {
      ticketId: "st-3",
      number: 44,
      category: "PLATFORM_USAGE",
      userId: "u3",
      userName: "Carla",
      userEmail: "carla@example.com",
      preview: "How do I connect my X account?",
      createdAt: new Date().toISOString(),
    };

    await page.goto("/support");
    await expect(
      page.getByRole("row").filter({ hasText: "SUP-0042" }),
    ).toBeVisible();
    await expect.poll(socket.isConnected).toBe(true);

    backend.addToQueue({
      ...ADMIN_SUPPORT_TICKETS[0]!,
      id: "st-3",
      number: 44,
      supportId: "SUP-0044",
      category: "PLATFORM_USAGE",
      user: { id: "u3", name: "Carla", email: "carla@example.com" },
      lastMessage: {
        senderRole: "USER",
        preview: created.preview,
        createdAt: created.createdAt,
      },
    });
    socket.emit("support:ticket_created", created);
    await expect(
      page.getByRole("row").filter({ hasText: "SUP-0044" }),
    ).toContainText("Platform usage inquiries");

    // Elsewhere in the panel: a toast with a shortcut to the chat.
    await page.goto("/");
    await expect.poll(socket.isConnected).toBe(true);
    socket.emit("support:ticket_created", { ...created, number: 45 });
    const toast = page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "New support request SUP-0045" });
    await expect(toast).toBeVisible();
    await expect(toast).toContainText("Platform usage inquiries · Carla");
    await toast.getByRole("button", { name: "Open" }).click();
    await expect(page).toHaveURL(/\/support\/st-3$/);
  });
});
