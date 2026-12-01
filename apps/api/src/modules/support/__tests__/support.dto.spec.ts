import "reflect-metadata";
import { describe, expect, it } from "vitest";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import {
  CreateSupportTicketDto,
  SendSupportMessageDto,
  SupportQueueQueryDto,
  UpdateSupportTicketStatusDto,
} from "../dto/support.dto";

/** Same options as the global ValidationPipe in main.ts. */
async function check<T extends object>(cls: new () => T, body: object) {
  const instance = plainToInstance(cls, body);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { instance, fields: errors.map((e) => e.property) };
}

describe("CreateSupportTicketDto", () => {
  it("accepts each of the three categories with a message", async () => {
    for (const category of [
      "PLATFORM_USAGE",
      "PAYMENTS_CREDITS",
      "TECHNICAL_ISSUE",
    ]) {
      const { fields } = await check(CreateSupportTicketDto, {
        category,
        message: "Hello",
      });
      expect(fields).toEqual([]);
    }
  });

  it("trims the message", async () => {
    const { instance } = await check(CreateSupportTicketDto, {
      category: "PLATFORM_USAGE",
      message: "  How do I export?  ",
    });
    expect(instance.message).toBe("How do I export?");
  });

  it("rejects unknown categories, empty or blank messages and extra fields", async () => {
    expect(
      (await check(CreateSupportTicketDto, { category: "SALES", message: "x" }))
        .fields,
    ).toEqual(["category"]);
    expect(
      (
        await check(CreateSupportTicketDto, {
          category: "PLATFORM_USAGE",
          message: "   \n ",
        })
      ).fields,
    ).toEqual(["message"]);
    expect((await check(CreateSupportTicketDto, {})).fields).toEqual([
      "category",
      "message",
    ]);
    expect(
      (
        await check(CreateSupportTicketDto, {
          category: "PLATFORM_USAGE",
          message: "x",
          status: "CLOSED",
        })
      ).fields,
    ).toEqual(["status"]);
  });

  it("limits the message to 4,000 characters (after trimming)", async () => {
    const at = (n: number) =>
      check(CreateSupportTicketDto, {
        category: "TECHNICAL_ISSUE",
        message: ` ${"a".repeat(n)} `,
      });
    expect((await at(4000)).fields).toEqual([]);
    expect((await at(4001)).fields).toEqual(["message"]);
  });
});

describe("SendSupportMessageDto", () => {
  it("requires some text", async () => {
    expect(
      (await check(SendSupportMessageDto, { content: "Thanks" })).fields,
    ).toEqual([]);
    expect(
      (await check(SendSupportMessageDto, { content: "  " })).fields,
    ).toEqual(["content"]);
    expect((await check(SendSupportMessageDto, { content: 5 })).fields).toEqual(
      ["content"],
    );
  });
});

describe("UpdateSupportTicketStatusDto", () => {
  it("only knows OPEN, IN_PROGRESS and CLOSED", async () => {
    for (const status of ["OPEN", "IN_PROGRESS", "CLOSED"]) {
      expect(
        (await check(UpdateSupportTicketStatusDto, { status })).fields,
      ).toEqual([]);
    }
    expect(
      (await check(UpdateSupportTicketStatusDto, { status: "RESOLVED" }))
        .fields,
    ).toEqual(["status"]);
  });
});

describe("SupportQueueQueryDto", () => {
  it("parses the query string (numbers arrive as strings)", async () => {
    const { instance, fields } = await check(SupportQueueQueryDto, {
      status: "active",
      category: "PAYMENTS_CREDITS",
      page: "2",
      limit: "50",
    });
    expect(fields).toEqual([]);
    expect(instance).toMatchObject({ page: 2, limit: 50 });
    expect((await check(SupportQueueQueryDto, {})).fields).toEqual([]);
    expect(
      (await check(SupportQueueQueryDto, { status: "all" })).fields,
    ).toEqual([]);
  });

  it("rejects unknown filters and out-of-range pages", async () => {
    expect(
      (
        await check(SupportQueueQueryDto, {
          status: "pending",
          category: "x",
          page: "0",
          limit: "500",
        })
      ).fields,
    ).toEqual(["status", "category", "page", "limit"]);
  });
});
