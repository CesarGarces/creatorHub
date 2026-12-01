/**
 * Support chat — integration test against a REAL PostgreSQL database.
 *
 * Runs the event-driven flow with real Nest wiring and real Prisma queries;
 * only Redis, Socket.IO and the email provider are replaced:
 *
 *   SupportService (user opens a request / chats / admin answers / closes)
 *     → publish "support.*" (DomainEventPublisher → in-memory Redis)
 *     → SupportListenerService
 *         → AppGateway (admins room / the user's room)      [recorded]
 *         → SupportAdminNotifierService → EmailService       [recorded]
 *
 *   DATABASE_URL=postgresql://... npx vitest --run test/
 *
 * Skipped when DATABASE_URL is not set or the schema is not applied.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConflictException, NotFoundException } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { prisma } from "@creator-hub/database";
import {
  DOMAIN_EVENT_PUBLISHER,
  DOMAIN_EVENT_SUBSCRIBER,
} from "@creator-hub/domain-events";
import { EmailProvider, EmailService } from "@creator-hub/email";
import { formatSupportTicketId } from "@creator-hub/shared-types";
import { AppGateway } from "../src/modules/websocket/websocket.gateway";
import { SupportService } from "../src/modules/support/support.service";
import { SupportListenerService } from "../src/modules/support/support-listener.service";
import { SupportAdminNotifierService } from "../src/modules/support/support-admin-notifier.service";

let dbReady = false;

beforeAll(async () => {
  if (!process.env.DATABASE_URL) return;
  try {
    await prisma.$queryRawUnsafe(`SELECT 1 FROM "SupportTicket" LIMIT 1`);
    dbReady = true;
  } catch {
    // DB unreachable or schema not applied — skip suite.
  }
});

const TIMEOUT = 30_000;

/** In-memory stand-in for Redis pub/sub (JSON round-trip like the real one). */
class InMemoryEventBus {
  private handlers = new Map<string, (event: unknown) => unknown>();
  async publish(channel: string, event: unknown) {
    const handler = this.handlers.get(channel);
    // Like RedisEventSubscriber: the handler is not awaited.
    if (handler) void handler(JSON.parse(JSON.stringify(event)));
  }
  async subscribe(channel: string, handler: (event: unknown) => unknown) {
    this.handlers.set(channel, handler);
  }
  async unsubscribe(channel: string) {
    this.handlers.delete(channel);
  }
}

class FakeEmailProvider extends EmailProvider {
  sent: { to: string; subject: string; html: string }[] = [];
  async send(options: { to: string; subject: string; html: string }) {
    this.sent.push(options);
    return { id: `email-${this.sent.length}`, success: true };
  }
}

/** Records what would be pushed over Socket.IO, and to whom. */
class RecordingGateway {
  pushes: { to: string[]; event: string; data: any }[] = [];
  emitToUser(userId: string, event: string, data: unknown) {
    this.pushes.push({ to: [userId], event, data });
  }
  emitToAdmins(event: string, data: unknown) {
    this.pushes.push({ to: ["admins"], event, data });
  }
  emitToUserAndAdmins(userId: string, event: string, data: unknown) {
    this.pushes.push({ to: [userId, "admins"], event, data });
  }
}

async function waitFor<T>(
  fn: () =>
    | Promise<T | null | undefined | false>
    | T
    | null
    | undefined
    | false,
  ms = 5000,
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - start > ms) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** Lets fire-and-forget handlers finish before asserting that nothing happened. */
const settle = () => new Promise((r) => setTimeout(r, 300));

describe("support chat (real DB)", () => {
  let moduleRef: TestingModule;
  let support: SupportService;
  let provider: FakeEmailProvider;
  let gateway: RecordingGateway;
  const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const userIds: string[] = [];
  let ana: { id: string; email: string };
  let bob: { id: string; email: string };
  let laura: { id: string; email: string };
  let omar: { id: string; email: string };
  let retired: { id: string; email: string };

  async function createUser(
    key: string,
    data: { name: string; role?: "USER" | "ADMIN"; isActive?: boolean },
  ) {
    const user = await prisma.user.create({
      data: {
        email: `it-support-${key}-${run}@test.local`,
        passwordHash: "x",
        ...data,
      },
      select: { id: true, email: true },
    });
    userIds.push(user.id);
    return user;
  }

  beforeAll(async () => {
    if (!dbReady) return;

    ana = await createUser("ana", { name: "Ana" });
    bob = await createUser("bob", { name: "Bob" });
    laura = await createUser("laura", { name: "Laura", role: "ADMIN" });
    omar = await createUser("omar", { name: "Omar", role: "ADMIN" });
    retired = await createUser("retired", {
      name: "Retired",
      role: "ADMIN",
      isActive: false,
    });

    provider = new FakeEmailProvider();
    gateway = new RecordingGateway();
    const bus = new InMemoryEventBus();
    moduleRef = await Test.createTestingModule({
      // Factories instead of class providers: vitest (esbuild) does not emit
      // decorator metadata, so Nest could not resolve class-typed
      // constructor params here. `nest build` (tsc) emits it in production.
      providers: [
        { provide: EmailProvider, useValue: provider },
        { provide: DOMAIN_EVENT_PUBLISHER, useValue: bus },
        { provide: DOMAIN_EVENT_SUBSCRIBER, useValue: bus },
        { provide: AppGateway, useValue: gateway },
        {
          provide: EmailService,
          useFactory: (p: EmailProvider) => new EmailService(p),
          inject: [EmailProvider],
        },
        {
          provide: SupportService,
          useFactory: (pub: any) => new SupportService(pub),
          inject: [DOMAIN_EVENT_PUBLISHER],
        },
        {
          provide: SupportAdminNotifierService,
          useFactory: (email: EmailService) =>
            new SupportAdminNotifierService(email),
          inject: [EmailService],
        },
        {
          provide: SupportListenerService,
          useFactory: (
            sub: any,
            gw: any,
            notifier: SupportAdminNotifierService,
          ) => new SupportListenerService(sub, gw, notifier),
          inject: [
            DOMAIN_EVENT_SUBSCRIBER,
            AppGateway,
            SupportAdminNotifierService,
          ],
        },
      ],
    }).compile();
    await moduleRef.init();
    support = moduleRef.get(SupportService);
  });

  afterAll(async () => {
    if (!dbReady) return;
    await moduleRef?.close();
    // Tickets and messages go with their users (onDelete: Cascade).
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  });

  const sentTo = (email: string) => provider.sent.filter((m) => m.to === email);
  const pushes = (event: string) =>
    gateway.pushes.filter((p) => p.event === event);

  it(
    "a request reaches the admin queue, every admin's inbox, and the chat flows both ways",
    async () => {
      if (!dbReady) return; // skip — no DB schema

      // 1. Ana picks "Payment and credit-related issues" and writes.
      const ticket = await support.createTicket(ana.id, {
        category: "PAYMENTS_CREDITS",
        message: "  I bought 1,000 credits but my balance still shows 40.  ",
      });
      expect(ticket).toMatchObject({
        status: "OPEN",
        category: "PAYMENTS_CREDITS",
        supportId: formatSupportTicketId(ticket.number),
        awaitingReply: true,
        messages: [
          {
            senderRole: "USER",
            senderName: "Ana",
            content: "I bought 1,000 credits but my balance still shows 40.",
          },
        ],
      });

      // 2. Live in the admins' queue (never in a user's room)…
      const live = await waitFor(() => pushes("support:ticket_created")[0]);
      expect(live.to).toEqual(["admins"]);
      expect(live.data).toMatchObject({
        ticketId: ticket.id,
        number: ticket.number,
        category: "PAYMENTS_CREDITS",
        userEmail: ana.email,
        preview: "I bought 1,000 credits but my balance still shows 40.",
      });

      // 3. …and one email per ACTIVE admin, naming the support ID + category.
      await waitFor(
        () =>
          sentTo(laura.email).length === 1 && sentTo(omar.email).length === 1,
      );
      const email = sentTo(laura.email)[0]!;
      expect(email.subject).toBe(
        `New support request ${ticket.supportId} — Payment and credit-related issues`,
      );
      expect(email.html).toContain(ana.email);
      expect(email.html).toContain(`/support/${ticket.id}`);
      expect(sentTo(retired.email)).toHaveLength(0);
      expect(sentTo(ana.email)).toHaveLength(0);
      const row = await prisma.supportTicket.findUniqueOrThrow({
        where: { id: ticket.id },
      });
      expect(row.adminsNotifiedAt).toBeInstanceOf(Date);

      // 4. The admin queue lists it with the user and the support ID.
      const queue = await support.listQueue({});
      const queued = queue.data.find((t) => t.id === ticket.id);
      expect(queued).toMatchObject({
        supportId: ticket.supportId,
        category: "PAYMENTS_CREDITS",
        user: { id: ana.id, email: ana.email, name: "Ana" },
        awaitingReply: true,
      });
      expect(queue.counts.OPEN).toBeGreaterThanOrEqual(1);

      // 5. Laura answers: the request is taken (IN_PROGRESS, assigned).
      const reply = await support.addAdminMessage(
        laura.id,
        ticket.id,
        "Thanks Ana — I can see the payment. Adding the credits now.",
      );
      expect(reply).toMatchObject({ senderRole: "ADMIN", senderName: "Laura" });
      const toAna = await waitFor(() =>
        pushes("support:message").find((p) => p.data.message.id === reply.id),
      );
      expect(toAna.to).toEqual([ana.id, "admins"]);
      expect(toAna.data).toMatchObject({
        ticketId: ticket.id,
        userId: ana.id,
        status: "IN_PROGRESS",
      });
      await waitFor(() =>
        pushes("support:ticket_updated").find(
          (p) =>
            p.data.ticketId === ticket.id && p.data.status === "IN_PROGRESS",
        ),
      );
      expect(
        await prisma.supportTicket.findUniqueOrThrow({
          where: { id: ticket.id },
        }),
      ).toMatchObject({ status: "IN_PROGRESS", assignedAdminId: laura.id });

      // 6. Ana answers back; Omar's later reply keeps Laura as assignee.
      const thanks = await support.addUserMessage(
        ana.id,
        ticket.id,
        "Got them!",
      );
      await waitFor(() =>
        pushes("support:message").find((p) => p.data.message.id === thanks.id),
      );
      await support.addAdminMessage(omar.id, ticket.id, "Anything else?");
      const detail = await support.getTicketForAdmin(ticket.id);
      expect(detail.assignedAdmin?.id).toBe(laura.id);
      expect(detail.messages.map((m) => [m.senderRole, m.senderName])).toEqual([
        ["USER", "Ana"],
        ["ADMIN", "Laura"],
        ["USER", "Ana"],
        ["ADMIN", "Omar"],
      ]);
      expect(detail.awaitingReply).toBe(false);

      // 7. Closed: Ana sees it closed and can't write in it anymore.
      await support.setStatus(ticket.id, "CLOSED");
      await waitFor(() =>
        pushes("support:ticket_updated").find(
          (p) => p.data.ticketId === ticket.id && p.data.status === "CLOSED",
        ),
      );
      await expect(
        support.addUserMessage(ana.id, ticket.id, "One more thing"),
      ).rejects.toBeInstanceOf(ConflictException);
      const [mine] = await support.listUserTickets(ana.id);
      expect(mine).toMatchObject({ id: ticket.id, status: "CLOSED" });
      expect(mine!.closedAt).not.toBeNull();

      // Nothing else was emailed along the way (only new requests email).
      await settle();
      expect(sentTo(laura.email)).toHaveLength(1);
      expect(sentTo(omar.email)).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "sends the admins exactly one email when every API replica gets the event",
    async () => {
      if (!dbReady) return; // skip — no DB schema
      const before = sentTo(laura.email).length;
      const ticket = await support.createTicket(bob.id, {
        category: "TECHNICAL_ISSUE",
        message: "The video export gets stuck at 99%",
      });
      await waitFor(() => sentTo(laura.email).length === before + 1);

      // 5 more "replicas" (separate service instances) get the same message.
      const emailService = moduleRef.get(EmailService);
      const event = pushes("support:ticket_created").find(
        (p) => p.data.ticketId === ticket.id,
      )!.data;
      const outcomes = await Promise.all(
        Array.from({ length: 5 }, () =>
          new SupportAdminNotifierService(emailService).notifyAdmins(event),
        ),
      );

      expect(outcomes.every((o) => o.status === "already-notified")).toBe(true);
      expect(sentTo(laura.email)).toHaveLength(before + 1);
      expect(sentTo(laura.email).at(-1)!.subject).toContain(
        "Platform bugs or technical problems",
      );
    },
    TIMEOUT,
  );

  it(
    "keeps requests private and limits how many a user keeps open",
    async () => {
      if (!dbReady) return; // skip — no DB schema
      // Bob has one open request from the previous test; open two more.
      const second = await support.createTicket(bob.id, {
        category: "PLATFORM_USAGE",
        message: "How do I connect my X account?",
      });
      const third = await support.createTicket(bob.id, {
        category: "PLATFORM_USAGE",
        message: "And can I schedule posts?",
      });
      // Support IDs keep counting up.
      expect(third.number).toBeGreaterThan(second.number);

      // A 4th open request is refused…
      await expect(
        support.createTicket(bob.id, {
          category: "PLATFORM_USAGE",
          message: "One more",
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      // …until one is closed.
      await support.setStatus(second.id, "CLOSED");
      const fourth = await support.createTicket(bob.id, {
        category: "PLATFORM_USAGE",
        message: "Now it works",
      });
      expect(fourth.status).toBe("OPEN");

      // Ana can't read or write in Bob's request.
      await expect(
        support.getUserTicket(ana.id, third.id),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        support.addUserMessage(ana.id, third.id, "hi"),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(
        (await support.listUserTickets(ana.id)).some((t) => t.id === third.id),
      ).toBe(false);

      // The queue filters by category.
      const usage = await support.listQueue({
        status: "all",
        category: "PLATFORM_USAGE",
        limit: 100,
      });
      expect(usage.data.every((t) => t.category === "PLATFORM_USAGE")).toBe(
        true,
      );
      expect(usage.data.map((t) => t.id)).toEqual(
        expect.arrayContaining([second.id, third.id, fourth.id]),
      );
    },
    TIMEOUT,
  );
});
