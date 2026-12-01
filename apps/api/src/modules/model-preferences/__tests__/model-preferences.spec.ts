import "reflect-metadata";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BadRequestException, ValidationPipe } from "@nestjs/common";
import { GUARDS_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "@creator-hub/auth";

vi.mock("@creator-hub/database", async (importOriginal) => {
  const { prismaMock } = await import("../../../__tests__/helpers/prisma-mock");
  return { ...(await importOriginal<object>()), prisma: prismaMock };
});

import {
  prismaMock,
  resetPrismaMock,
} from "../../../__tests__/helpers/prisma-mock";
import { ModelPreferencesService } from "../model-preferences.service";
import { ModelPreferencesController } from "../model-preferences.controller";
import { UpdateModelPreferencesDto } from "../dto/update-model-preferences.dto";

const SAVED_AT = new Date("2026-12-02T10:00:00.000Z");
const ALL_MODELS = { text: null, image: null, video: null };
const NO_FAVORITES = { text: [], image: [], video: [] };

describe("ModelPreferencesService", () => {
  const service = new ModelPreferencesService();

  beforeEach(() => resetPrismaMock());

  describe("getPreferences", () => {
    it("answers 'all models' to users who never customized them", async () => {
      prismaMock.userModelPreferences.findUnique.mockResolvedValue(null);

      expect(await service.getPreferences("u1")).toEqual({
        selections: ALL_MODELS,
        favorites: NO_FAVORITES,
        updatedAt: null,
      });
      expect(prismaMock.userModelPreferences.findUnique).toHaveBeenCalledWith({
        where: { userId: "u1" },
        select: { selections: true, favorites: true, updatedAt: true },
      });
    });

    it("returns the saved lists, normalized", async () => {
      prismaMock.userModelPreferences.findUnique.mockResolvedValue({
        selections: {
          text: ["deepseek/v4", "deepseek/v4", 3],
          image: [],
          legacy: ["x"],
        },
        favorites: { text: ["deepseek/v4", "deepseek/v4"], image: "x" },
        updatedAt: SAVED_AT,
      });

      expect(await service.getPreferences("u1")).toEqual({
        selections: { text: ["deepseek/v4"], image: null, video: null },
        favorites: { text: ["deepseek/v4"], image: [], video: [] },
        updatedAt: SAVED_AT.toISOString(),
      });
    });
  });

  describe("savePreferences", () => {
    beforeEach(() => {
      prismaMock.userModelPreferences.upsert.mockResolvedValue({
        updatedAt: SAVED_AT,
      });
      prismaMock.userModelPreferences.deleteMany.mockResolvedValue({
        count: 1,
      });
    });

    it("keeps only ids of existing models of each category", async () => {
      prismaMock.modelMetadata.findMany.mockResolvedValue([
        { modelId: "deepseek/v4", taskType: "text-generation" },
        { modelId: "flux/pro", taskType: "image-generation" },
        { modelId: "kling/v2", taskType: "video-generation" },
      ]);

      const result = await service.savePreferences("u1", {
        selections: {
          // "flux/pro" is an image model: not valid in the text list.
          text: ["deepseek/v4", "flux/pro", "made-up/model"],
          image: ["flux/pro"],
          video: ["kling/v2"],
        },
        favorites: {
          text: ["deepseek/v4", "kling/v2"],
          video: ["kling/v2", "gone/model"],
        },
      });

      expect(result).toEqual({
        selections: {
          text: ["deepseek/v4"],
          image: ["flux/pro"],
          video: ["kling/v2"],
        },
        favorites: { text: ["deepseek/v4"], image: [], video: ["kling/v2"] },
        updatedAt: SAVED_AT.toISOString(),
      });
      // One lookup for selections and favorites.
      expect(prismaMock.modelMetadata.findMany).toHaveBeenCalledTimes(1);
      const query = prismaMock.modelMetadata.findMany.mock.calls[0]![0];
      expect(query.where.modelId.in.sort()).toEqual(
        [
          "deepseek/v4",
          "flux/pro",
          "gone/model",
          "kling/v2",
          "made-up/model",
        ].sort(),
      );
      expect(query.where.taskType).toEqual({
        in: ["text-generation", "image-generation", "video-generation"],
      });

      const upsert = prismaMock.userModelPreferences.upsert.mock.calls[0]![0];
      expect(upsert.where).toEqual({ userId: "u1" });
      expect(upsert.create).toEqual({
        userId: "u1",
        selections: result.selections,
        favorites: result.favorites,
      });
      expect(upsert.update).toEqual({
        selections: result.selections,
        favorites: result.favorites,
      });
    });

    it("saves untouched categories as 'all models'", async () => {
      prismaMock.modelMetadata.findMany.mockResolvedValue([
        { modelId: "flux/pro", taskType: "image-generation" },
      ]);

      const result = await service.savePreferences("u1", {
        selections: { image: ["flux/pro"] },
        favorites: {},
      });

      expect(result.selections).toEqual({
        text: null,
        image: ["flux/pro"],
        video: null,
      });
      expect(result.favorites).toEqual(NO_FAVORITES);
    });

    it("a list with no known model becomes 'all models'", async () => {
      prismaMock.modelMetadata.findMany.mockResolvedValue([
        { modelId: "flux/pro", taskType: "image-generation" },
      ]);

      const result = await service.savePreferences("u1", {
        selections: { text: ["retired/model"], image: ["flux/pro"] },
        favorites: {},
      });

      expect(result.selections.text).toBeNull();
      expect(result.selections.image).toEqual(["flux/pro"]);
    });

    it("favorites alone keep the row (every model shown, favorites first)", async () => {
      prismaMock.modelMetadata.findMany.mockResolvedValue([
        { modelId: "deepseek/v4", taskType: "text-generation" },
      ]);

      const result = await service.savePreferences("u1", {
        selections: {},
        favorites: { text: ["deepseek/v4"] },
      });

      expect(result).toEqual({
        selections: ALL_MODELS,
        favorites: { text: ["deepseek/v4"], image: [], video: [] },
        updatedAt: SAVED_AT.toISOString(),
      });
      expect(prismaMock.userModelPreferences.upsert).toHaveBeenCalled();
      expect(prismaMock.userModelPreferences.deleteMany).not.toHaveBeenCalled();
    });

    it("keeps the saved favorites when a client doesn't send them", async () => {
      prismaMock.userModelPreferences.findUnique.mockResolvedValue({
        favorites: { video: ["kling/v2"] },
      });
      prismaMock.modelMetadata.findMany.mockResolvedValue([
        { modelId: "kling/v2", taskType: "video-generation" },
        { modelId: "deepseek/v4", taskType: "text-generation" },
      ]);

      const result = await service.savePreferences("u1", {
        selections: { text: ["deepseek/v4"] },
      });

      expect(result.favorites).toEqual({
        text: [],
        image: [],
        video: ["kling/v2"],
      });
      expect(prismaMock.userModelPreferences.findUnique).toHaveBeenCalledWith({
        where: { userId: "u1" },
        select: { favorites: true },
      });
    });

    it("removes the row when nothing is customized", async () => {
      const result = await service.savePreferences("u1", {
        selections: { text: null, image: [] },
        favorites: { text: [] },
      });

      expect(result).toEqual({
        selections: ALL_MODELS,
        favorites: NO_FAVORITES,
        updatedAt: null,
      });
      // Nothing to look up, nothing to store.
      expect(prismaMock.modelMetadata.findMany).not.toHaveBeenCalled();
      expect(prismaMock.userModelPreferences.upsert).not.toHaveBeenCalled();
      expect(prismaMock.userModelPreferences.deleteMany).toHaveBeenCalledWith({
        where: { userId: "u1" },
      });
    });

    it("removes the row when none of the ids exist", async () => {
      prismaMock.modelMetadata.findMany.mockResolvedValue([]);

      const result = await service.savePreferences("u1", {
        selections: { video: ["gone/model"] },
        favorites: { video: ["gone/model"] },
      });

      expect(result.updatedAt).toBeNull();
      expect(prismaMock.userModelPreferences.upsert).not.toHaveBeenCalled();
      expect(prismaMock.userModelPreferences.deleteMany).toHaveBeenCalled();
    });
  });

  it("reset removes the user's row: all models, no favorites", async () => {
    prismaMock.userModelPreferences.deleteMany.mockResolvedValue({ count: 1 });

    expect(await service.resetPreferences("u1")).toEqual({
      selections: ALL_MODELS,
      favorites: NO_FAVORITES,
      updatedAt: null,
    });
    expect(prismaMock.userModelPreferences.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1" },
    });
  });
});

describe("PUT /user/model-preferences body", () => {
  // Same options as the global pipe in main.ts.
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  });
  const validate = (body: unknown) =>
    pipe.transform(body, {
      type: "body",
      metatype: UpdateModelPreferencesDto,
    });

  it("accepts id lists and nulls per category", async () => {
    const body = {
      selections: {
        text: ["deepseek-ai/DeepSeek-V4-Flash", "google/gemini-2.5-flash"],
        image: null,
        video: ["bytedance/seedance-1-pro:free"],
      },
    };
    await expect(validate(body)).resolves.toMatchObject(body);
  });

  it("accepts favorites per category", async () => {
    const body = {
      selections: { text: null },
      favorites: { text: ["deepseek/v4"], video: [] },
    };
    await expect(validate(body)).resolves.toMatchObject(body);
  });

  it("accepts a partial body (missing categories = all models)", async () => {
    await expect(
      validate({ selections: { image: ["flux/pro"] } }),
    ).resolves.toBeDefined();
    await expect(validate({ selections: {} })).resolves.toBeDefined();
  });

  it.each([
    ["a missing selections object", {}],
    ["selections that aren't an object", { selections: ["flux/pro"] }],
    ["a list that isn't an array", { selections: { text: "deepseek/v4" } }],
    ["a non-string id", { selections: { text: [42] } }],
    ["an id with spaces", { selections: { text: ["rm -rf"] } }],
    ["an id that is too long", { selections: { text: ["x".repeat(201)] } }],
    [
      "too many ids",
      {
        selections: {
          text: Array.from({ length: 201 }, (_, i) => `m-${i}`),
        },
      },
    ],
    ["an unknown category", { selections: { audio: ["x"] } }],
    [
      "favorites that aren't an object",
      { selections: {}, favorites: ["deepseek/v4"] },
    ],
    [
      "too many favorites",
      {
        selections: {},
        favorites: { text: Array.from({ length: 21 }, (_, i) => `m-${i}`) },
      },
    ],
    ["a bad favorite id", { selections: {}, favorites: { text: ["a b"] } }],
    [
      "an unknown favorites category",
      { selections: {}, favorites: { audio: ["x"] } },
    ],
    ["unexpected top-level fields", { selections: {}, userId: "someone-else" }],
  ])("rejects %s", async (_label, body) => {
    await expect(validate(body)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("ModelPreferencesController", () => {
  const service = {
    getPreferences: vi.fn(),
    savePreferences: vi.fn(),
    resetPreferences: vi.fn(),
  };
  const controller = new ModelPreferencesController(
    service as unknown as ModelPreferencesService,
  );

  beforeEach(() => vi.clearAllMocks());

  it("lives under /user and requires authentication", () => {
    expect(Reflect.getMetadata(PATH_METADATA, ModelPreferencesController)).toBe(
      "user/model-preferences",
    );
    expect(
      Reflect.getMetadata(GUARDS_METADATA, ModelPreferencesController),
    ).toEqual([JwtAuthGuard]);
  });

  it("reads, saves and resets the signed-in user's preferences only", async () => {
    const preferences = {
      selections: ALL_MODELS,
      favorites: NO_FAVORITES,
      updatedAt: null,
    };
    service.getPreferences.mockResolvedValue(preferences);
    service.savePreferences.mockResolvedValue(preferences);
    service.resetPreferences.mockResolvedValue(preferences);
    const selections = { image: ["flux/pro"] };
    const favorites = { image: ["flux/pro"] };

    await expect(controller.getPreferences("u1")).resolves.toBe(preferences);
    await expect(
      controller.savePreferences("u1", { selections, favorites }),
    ).resolves.toBe(preferences);
    await expect(controller.resetPreferences("u1")).resolves.toBe(preferences);

    expect(service.getPreferences).toHaveBeenCalledWith("u1");
    expect(service.savePreferences).toHaveBeenCalledWith("u1", {
      selections,
      favorites,
    });
    expect(service.resetPreferences).toHaveBeenCalledWith("u1");
  });
});
