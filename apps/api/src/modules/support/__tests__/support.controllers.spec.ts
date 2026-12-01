/**
 * Support controllers: who may call what (guards), rate limits, and the
 * HTTP routes through Nest's router. Body validation is covered by
 * support.dto.spec.ts (vitest/esbuild emits no decorator metadata, so the
 * ValidationPipe can't see DTO types in an in-source HTTP test).
 */
import "reflect-metadata";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import request from "supertest";
import * as bodyParser from "body-parser";
import { Test } from "@nestjs/testing";
import type { ExecutionContext, INestApplication } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "@creator-hub/auth";

vi.mock("@creator-hub/database", () => ({ prisma: {} }));

import { AdminGuard } from "../../admin/admin.guard";
import { SupportController } from "../support.controller";
import { AdminSupportController } from "../admin-support.controller";
import { SupportService } from "../support.service";

const service = {
  listUserTickets: vi.fn(),
  createTicket: vi.fn(),
  getUserTicket: vi.fn(),
  addUserMessage: vi.fn(),
  listQueue: vi.fn(),
  getTicketForAdmin: vi.fn(),
  addAdminMessage: vi.fn(),
  setStatus: vi.fn(),
};

beforeEach(() => {
  for (const fn of Object.values(service)) fn.mockReset();
});

describe("guards and rate limits", () => {
  it("the user side needs a session; the admin side also needs the ADMIN role", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, SupportController)).toEqual([
      JwtAuthGuard,
    ]);
    expect(
      Reflect.getMetadata(GUARDS_METADATA, AdminSupportController),
    ).toEqual([JwtAuthGuard, AdminGuard]);
  });

  it("limits new requests to 5 per hour (each one emails every admin)", () => {
    const handler = SupportController.prototype.create;
    expect(Reflect.getMetadata("THROTTLER:LIMITdefault", handler)).toBe(5);
    expect(Reflect.getMetadata("THROTTLER:TTLdefault", handler)).toBe(
      3_600_000,
    );
    const send = SupportController.prototype.send;
    expect(Reflect.getMetadata("THROTTLER:LIMITdefault", send)).toBe(30);
  });
});

describe("controllers pass the signed-in user to the service", () => {
  const user = new SupportController(service as unknown as SupportService);
  const admin = new AdminSupportController(
    service as unknown as SupportService,
  );

  it("user endpoints wrap results in { success, data }", async () => {
    service.createTicket.mockResolvedValue({ id: "t1" });
    service.listUserTickets.mockResolvedValue([{ id: "t1" }]);
    service.getUserTicket.mockResolvedValue({ id: "t1", messages: [] });
    service.addUserMessage.mockResolvedValue({ id: "m1" });

    expect(
      await user.create("u1", { category: "PLATFORM_USAGE", message: "Hi" }),
    ).toEqual({ success: true, data: { id: "t1" } });
    expect(service.createTicket).toHaveBeenCalledWith("u1", {
      category: "PLATFORM_USAGE",
      message: "Hi",
    });
    expect(await user.list("u1")).toEqual({
      success: true,
      data: [{ id: "t1" }],
    });
    expect((await user.get("u1", "t1")).data).toEqual({
      id: "t1",
      messages: [],
    });
    expect(service.getUserTicket).toHaveBeenCalledWith("u1", "t1");
    expect(await user.send("u1", "t1", { content: "More info" })).toEqual({
      success: true,
      data: { id: "m1" },
    });
    expect(service.addUserMessage).toHaveBeenCalledWith(
      "u1",
      "t1",
      "More info",
    );
  });

  it("admin endpoints reply as the acting admin and change status", async () => {
    service.addAdminMessage.mockResolvedValue({ id: "m2" });
    service.setStatus.mockResolvedValue({ id: "t1", status: "CLOSED" });
    service.listQueue.mockResolvedValue({ data: [] });

    expect(await admin.reply("a1", "t1", { content: "Done" })).toEqual({
      id: "m2",
    });
    expect(service.addAdminMessage).toHaveBeenCalledWith("a1", "t1", "Done");
    await admin.setStatus("t1", { status: "CLOSED" });
    expect(service.setStatus).toHaveBeenCalledWith("t1", "CLOSED");
    await admin.listQueue({ status: "CLOSED", page: 2 });
    expect(service.listQueue).toHaveBeenCalledWith({
      status: "CLOSED",
      page: 2,
    });
  });
});

describe("HTTP routes", () => {
  let app: INestApplication;
  /** Who the fake JWT guard signs in. */
  let currentUser: { id: string; role: "USER" | "ADMIN" } | null;

  beforeAll(async () => {
    // What `nest build` (tsc) emits and esbuild doesn't: the constructor's
    // parameter types, which Nest's injector reads.
    for (const controller of [SupportController, AdminSupportController]) {
      Reflect.defineMetadata("design:paramtypes", [SupportService], controller);
    }
    const moduleRef = await Test.createTestingModule({
      controllers: [SupportController, AdminSupportController],
      providers: [{ provide: SupportService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: ExecutionContext) => {
          if (!currentUser) return false;
          ctx.switchToHttp().getRequest().user = currentUser;
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication({ bodyParser: false });
    app.use(bodyParser.json());
    app.setGlobalPrefix("api/v1");
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    currentUser = { id: "u1", role: "USER" };
  });

  it("a user opens a request and chats in it", async () => {
    service.createTicket.mockResolvedValue({ id: "t1", supportId: "SUP-0001" });
    service.addUserMessage.mockResolvedValue({ id: "m2" });

    const created = await request(app.getHttpServer())
      .post("/api/v1/support/tickets")
      .send({ category: "TECHNICAL_ISSUE", message: "Export fails" })
      .expect(201);
    expect(created.body).toEqual({
      success: true,
      data: { id: "t1", supportId: "SUP-0001" },
    });
    expect(service.createTicket).toHaveBeenCalledWith("u1", {
      category: "TECHNICAL_ISSUE",
      message: "Export fails",
    });

    await request(app.getHttpServer())
      .post("/api/v1/support/tickets/t1/messages")
      .send({ content: "Here is a screenshot" })
      .expect(201);
    expect(service.addUserMessage).toHaveBeenCalledWith(
      "u1",
      "t1",
      "Here is a screenshot",
    );
  });

  it("requires a session", async () => {
    currentUser = null;
    await request(app.getHttpServer())
      .get("/api/v1/support/tickets")
      .expect(403);
    expect(service.listUserTickets).not.toHaveBeenCalled();
  });

  it("keeps regular users out of the admin queue", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/admin/support/tickets")
      .expect(403);
    await request(app.getHttpServer())
      .post("/api/v1/admin/support/tickets/t1/messages")
      .send({ content: "I am not an admin" })
      .expect(403);
    await request(app.getHttpServer())
      .put("/api/v1/admin/support/tickets/t1/status")
      .send({ status: "CLOSED" })
      .expect(403);
    expect(service.listQueue).not.toHaveBeenCalled();
    expect(service.addAdminMessage).not.toHaveBeenCalled();
    expect(service.setStatus).not.toHaveBeenCalled();
  });

  it("lets admins work the queue", async () => {
    currentUser = { id: "a1", role: "ADMIN" };
    service.listQueue.mockResolvedValue({ data: [], meta: {}, counts: {} });
    service.getTicketForAdmin.mockResolvedValue({ id: "t1", messages: [] });
    service.addAdminMessage.mockResolvedValue({ id: "m3" });
    service.setStatus.mockResolvedValue({ id: "t1", status: "CLOSED" });

    await request(app.getHttpServer())
      .get("/api/v1/admin/support/tickets")
      .expect(200);
    await request(app.getHttpServer())
      .get("/api/v1/admin/support/tickets/t1")
      .expect(200, { id: "t1", messages: [] });
    await request(app.getHttpServer())
      .post("/api/v1/admin/support/tickets/t1/messages")
      .send({ content: "Fixed" })
      .expect(201, { id: "m3" });
    expect(service.addAdminMessage).toHaveBeenCalledWith("a1", "t1", "Fixed");
    await request(app.getHttpServer())
      .put("/api/v1/admin/support/tickets/t1/status")
      .send({ status: "CLOSED" })
      .expect(200);
    expect(service.setStatus).toHaveBeenCalledWith("t1", "CLOSED");
  });
});
