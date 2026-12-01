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
import { useModelPreferencesStore } from "@/store/model-preferences.store";

const apiMock = vi.mocked(api);
const store = () => useModelPreferencesStore.getState();

const ALL = { text: null, image: null, video: null };
const NONE = { text: [], image: [], video: [] };
const SAVED = {
  selections: { text: ["deepseek/v4"], image: null, video: null },
  updatedAt: "2026-12-02T10:00:00.000Z",
};

function deferred<T = unknown>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets queued saves run. */
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  vi.resetAllMocks();
  await flush(); // previous test's queue
  useModelPreferencesStore.setState(
    useModelPreferencesStore.getInitialState(),
    true,
  );
});

describe("loading", () => {
  it("takes the user's saved selections", async () => {
    apiMock.get.mockResolvedValue(SAVED);

    await store().load("u1");

    expect(apiMock.get).toHaveBeenCalledWith("/user/model-preferences");
    expect(store()).toMatchObject({
      ownerId: "u1",
      isHydrated: true,
      selections: SAVED.selections,
      saved: SAVED.selections,
    });
  });

  it("is shared by every menu: one request per user", async () => {
    const request = deferred();
    apiMock.get.mockReturnValue(request.promise as never);

    const first = store().load("u1");
    const second = store().load("u1");
    expect(store().isHydrated).toBe(false);
    request.resolve(SAVED);
    await Promise.all([first, second]);
    await store().load("u1"); // already loaded

    expect(apiMock.get).toHaveBeenCalledTimes(1);
    expect(store().isHydrated).toBe(true);
  });

  it("refresh asks for the latest saved version (Settings)", async () => {
    apiMock.get.mockResolvedValueOnce({ selections: ALL, updatedAt: null });
    await store().load("u1");
    apiMock.get.mockResolvedValueOnce(SAVED);

    await store().load("u1", { refresh: true });

    expect(apiMock.get).toHaveBeenCalledTimes(2);
    expect(store().selections).toEqual(SAVED.selections);
  });

  it("normalizes what the API answers", async () => {
    apiMock.get.mockResolvedValue({
      selections: { text: ["a", "a", 3], image: [], extra: ["x"] },
    });

    await store().load("u1");

    expect(store().selections).toEqual({
      text: ["a"],
      image: null,
      video: null,
    });
  });

  it("a failed load keeps every model available", async () => {
    apiMock.get.mockRejectedValue(new Error("offline"));

    await store().load("u1");

    expect(store().isHydrated).toBe(true);
    expect(store().selections).toEqual(ALL);
  });

  it("signed out: nothing to load", async () => {
    await store().load(null);

    expect(apiMock.get).not.toHaveBeenCalled();
    expect(store().selections).toEqual(ALL);
  });

  it("another user starts from scratch and ignores the previous answer", async () => {
    const request = deferred();
    apiMock.get.mockReturnValueOnce(request.promise as never);
    const first = store().load("u1");

    apiMock.get.mockResolvedValueOnce({ selections: ALL, updatedAt: null });
    await store().load("u2");
    request.resolve(SAVED); // u1's late answer
    await first;

    expect(store().ownerId).toBe("u2");
    expect(store().selections).toEqual(ALL);
  });

  it("changes made while loading win over the loaded ones", async () => {
    const request = deferred();
    const save = deferred();
    apiMock.get.mockReturnValue(request.promise as never);
    apiMock.put.mockReturnValue(save.promise as never);
    const loading = store().load("u1");

    store().setSelection("image", ["flux"]);
    request.resolve(SAVED);
    await loading;

    expect(store().selections.image).toEqual(["flux"]);
    expect(store().isHydrated).toBe(true);

    save.resolve({});
    await flush();
    expect(store().saved.image).toEqual(["flux"]);
  });
});

describe("saving", () => {
  beforeEach(async () => {
    apiMock.get.mockResolvedValue({ selections: ALL, updatedAt: null });
    await store().load("u1");
  });

  it("applies a change at once and saves every category", async () => {
    apiMock.put.mockResolvedValue({});

    store().setSelection("video", ["kling/v2"]);

    expect(store().selections.video).toEqual(["kling/v2"]);
    await flush();
    expect(apiMock.put).toHaveBeenCalledWith("/user/model-preferences", {
      selections: { text: null, image: null, video: ["kling/v2"] },
      favorites: NONE,
    });
    expect(store().saved.video).toEqual(["kling/v2"]);
  });

  it("quick changes collapse into one save of the latest selections", async () => {
    const first = deferred();
    apiMock.put.mockReturnValueOnce(first.promise as never);
    apiMock.put.mockResolvedValue({});

    store().setSelection("text", ["a"]);
    await flush();
    store().setSelection("text", ["a", "b"]);
    store().setSelection("text", ["b"]);
    first.resolve({});
    await flush();
    await flush();

    expect(apiMock.put).toHaveBeenCalledTimes(2);
    expect(apiMock.put).toHaveBeenLastCalledWith("/user/model-preferences", {
      selections: { text: ["b"], image: null, video: null },
      favorites: NONE,
    });
  });

  it("does nothing when the selection doesn't change", async () => {
    store().setSelection("text", null);
    store().setSelection("text", []);
    await flush();

    expect(apiMock.put).not.toHaveBeenCalled();
  });

  it("a failed save puts back the last saved selections and is counted", async () => {
    apiMock.put.mockRejectedValue(new Error("500"));

    store().setSelection("image", ["flux"]);
    await flush();

    expect(store().selections).toEqual(ALL);
    expect(store().saveErrors).toBe(1);
  });

  it("reset deletes the saved row and lists every model again", async () => {
    apiMock.put.mockResolvedValue({});
    apiMock.delete.mockResolvedValue({});
    store().setSelection("image", ["flux"]);
    await flush();

    await store().reset();

    expect(apiMock.delete).toHaveBeenCalledWith("/user/model-preferences");
    expect(store().selections).toEqual(ALL);
    expect(store().saved).toEqual(ALL);
  });
});

describe("favorites", () => {
  beforeEach(async () => {
    apiMock.get.mockResolvedValue({
      selections: ALL,
      favorites: { text: ["deepseek/v4"], image: [], video: [] },
      updatedAt: null,
    });
    apiMock.put.mockResolvedValue({});
    apiMock.delete.mockResolvedValue({});
    await store().load("u1");
  });

  it("loads the saved favorites", () => {
    expect(store().favorites.text).toEqual(["deepseek/v4"]);
    expect(store().savedFavorites.text).toEqual(["deepseek/v4"]);
  });

  it("adds and removes a favorite, saved with the selections", async () => {
    store().setFavorite("text", "openai/gpt", true);
    expect(store().favorites.text).toEqual(["deepseek/v4", "openai/gpt"]);
    await flush();
    expect(apiMock.put).toHaveBeenLastCalledWith("/user/model-preferences", {
      selections: ALL,
      favorites: {
        text: ["deepseek/v4", "openai/gpt"],
        image: [],
        video: [],
      },
    });

    store().setFavorite("text", "deepseek/v4", false);
    await flush();
    expect(store().favorites.text).toEqual(["openai/gpt"]);
    expect(store().savedFavorites.text).toEqual(["openai/gpt"]);
  });

  it("switching a favorite off takes it out of the favorites, in one save", async () => {
    store().setSelection("text", ["openai/gpt"]);
    await flush();

    expect(store().favorites.text).toEqual([]);
    expect(apiMock.put).toHaveBeenCalledTimes(1);
    expect(apiMock.put).toHaveBeenCalledWith("/user/model-preferences", {
      selections: { text: ["openai/gpt"], image: null, video: null },
      favorites: NONE,
    });
  });

  it("back to 'all models' keeps the favorites", async () => {
    store().setSelection("text", ["deepseek/v4", "openai/gpt"]);
    await flush();
    store().setSelection("text", null);

    expect(store().favorites.text).toEqual(["deepseek/v4"]);
  });

  it("a failed save puts the favorites back", async () => {
    apiMock.put.mockRejectedValue(new Error("500"));

    store().setFavorite("text", "deepseek/v4", false);
    await flush();

    expect(store().favorites.text).toEqual(["deepseek/v4"]);
    expect(store().saveErrors).toBe(1);
  });

  it("reset shows every model again but keeps the favorites (PUT)", async () => {
    store().setSelection("image", ["flux"]);
    await flush();

    await store().reset();

    expect(apiMock.delete).not.toHaveBeenCalled();
    expect(apiMock.put).toHaveBeenLastCalledWith("/user/model-preferences", {
      selections: ALL,
      favorites: { text: ["deepseek/v4"], image: [], video: [] },
    });
    expect(store().selections).toEqual(ALL);
    expect(store().favorites.text).toEqual(["deepseek/v4"]);
  });
});
