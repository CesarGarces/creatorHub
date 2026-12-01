import { expect, test } from "@playwright/test";
import { mockApi, type MockHandler } from "../fixtures/api-mock";
import { expectAccessible } from "../fixtures/a11y";
import { liveSocket } from "../fixtures/live-socket";
import { signInWeb, webApiRoutes } from "../fixtures/web-data";
import { webPageRoutes } from "../fixtures/web-pages";

test.describe("web · Support", () => {
  test("asks how we can help, starts a chat in the chosen category and shows replies live", async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    let created: Record<string, unknown> | null = null;
    const create: MockHandler = ({ body }) => {
      const { category, message } = body as {
        category: string;
        message: string;
      };
      const now = new Date().toISOString();
      created = {
        id: "st-9",
        number: 44,
        supportId: "SUP-0044",
        category,
        status: "OPEN",
        createdAt: now,
        updatedAt: now,
        lastMessageAt: now,
        closedAt: null,
        messageCount: 1,
        lastMessage: { senderRole: "USER", preview: message, createdAt: now },
        awaitingReply: true,
        messages: [
          {
            id: "sm-1",
            ticketId: "st-9",
            senderRole: "USER",
            senderName: "Ana",
            content: message,
            createdAt: now,
          },
        ],
      };
      return { success: true, data: created };
    };
    const api = await mockApi(
      context,
      {
        ...webApiRoutes,
        ...webPageRoutes,
        // A first-time visitor: no requests yet.
        "GET /support/tickets": () => ({
          success: true,
          data: created ? [created] : [],
        }),
        "POST /support/tickets": create,
      },
      baseURL!,
    );
    const socket = await liveSocket(context, baseURL!);
    await signInWeb(context, baseURL!);

    await page.goto("/support");
    await expect(
      page.getByRole("heading", { level: 1, name: "Support" }),
    ).toBeVisible();
    await expect(page.getByText("Hi Ana! How can we help you?")).toBeVisible();
    const options = page
      .getByRole("group", { name: "Choose what your question is about:" })
      .getByRole("button");
    await expect(options).toHaveCount(3);
    await expect(options.nth(0)).toContainText("Platform usage inquiries");
    await expect(options.nth(1)).toContainText(
      "Payment and credit-related issues",
    );
    await expect(options.nth(2)).toContainText(
      "Platform bugs or technical problems",
    );
    const composer = page.getByRole("textbox", { name: "Message" });
    await expect(composer).toBeDisabled();
    await expectAccessible(page, testInfo, "support · how can we help");

    // Pick a category → the chat begins.
    await options.nth(1).click();
    await expect(composer).toBeEnabled();
    await composer.fill(
      "I bought 1,000 credits but my balance still shows 40.",
    );
    await composer.press("Enter");

    await expect
      .poll(() => api.calls("POST", "/support/tickets"))
      .toHaveLength(1);
    expect(api.calls("POST", "/support/tickets")[0]?.body).toEqual({
      category: "PAYMENTS_CREDITS",
      message: "I bought 1,000 credits but my balance still shows 40.",
    });
    await expect(page.getByText("SUP-0044").first()).toBeVisible();
    await expect(
      page.getByText("Your request is in the queue", { exact: false }),
    ).toBeVisible();

    // Support answers — it appears in the chat without reloading.
    await expect.poll(socket.isConnected).toBe(true);
    socket.emit("support:message", {
      ticketId: "st-9",
      number: 44,
      userId: "u1",
      status: "IN_PROGRESS",
      message: {
        id: "sm-2",
        ticketId: "st-9",
        senderRole: "ADMIN",
        senderName: "Laura",
        content: "Hi Ana! I can see the payment — adding the credits now.",
        createdAt: new Date().toISOString(),
      },
    });
    const log = page.getByRole("log");
    await expect(log).toContainText("adding the credits now");
    await expect(log).toContainText("Laura");
    await expect(page.getByText("An agent is helping you.")).toBeVisible();
    await expectAccessible(page, testInfo, "support · conversation");
  });

  test("is in the sidebar", async ({ page, context, baseURL }) => {
    await mockApi(context, { ...webApiRoutes, ...webPageRoutes }, baseURL!);
    await signInWeb(context, baseURL!);
    await page.goto("/dashboard");
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Support" })
      .click();
    await expect(page).toHaveURL(/\/support$/);
    await expect(
      page.getByRole("row").or(page.getByRole("button", { name: /SUP-0042/ })),
    ).toBeVisible();
  });
});
