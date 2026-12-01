import { describe, expect, it } from "vitest";
import type { ModelSelections } from "@creator-hub/shared-types";
import {
  applyModelSelections,
  dedupeModels,
  effectiveSelection,
  favoritesFirst,
  sameFavorites,
  toggleFavorite,
  sameSelections,
  toggleModelSelection,
  type CatalogModel,
} from "@/lib/model-preferences";

const model = (
  modelId: string,
  taskType: string,
  isActive = true,
): CatalogModel & { key: string } => ({
  modelId,
  taskType,
  isActive,
  key: `${modelId}@${taskType}`,
});

const ALL: ModelSelections = { text: null, image: null, video: null };
const selections = (s: Partial<ModelSelections>): ModelSelections => ({
  ...ALL,
  ...s,
});

const ids = (list: readonly CatalogModel[]) => list.map((m) => m.modelId);

describe("dedupeModels", () => {
  it("keeps one entry per modelId, in first-seen order, preferring active", () => {
    const inactive = { ...model("dup", "text-generation", false), key: "a" };
    const active = { ...model("dup", "text-generation", true), key: "b" };
    const other = model("other", "text-generation");

    const result = dedupeModels([inactive, other, active]);

    expect(ids(result)).toEqual(["dup", "other"]);
    expect(result[0]!.key).toBe("b");
  });
});

describe("applyModelSelections", () => {
  const catalog = [
    model("gpt", "text-generation"),
    model("deepseek", "text-generation"),
    model("flux", "image-generation"),
    model("sdxl", "image-generation"),
    model("kling", "video-generation"),
    model("embed", "embedding"),
  ];

  it("lists every model when nothing is customized", () => {
    expect(applyModelSelections(catalog, ALL)).toEqual({
      models: catalog,
      fallback: [],
    });
  });

  it("lists only the chosen models of a customized category, in catalog order", () => {
    const { models, fallback } = applyModelSelections(
      catalog,
      selections({ text: ["deepseek"], image: ["sdxl", "flux"] }),
    );

    expect(ids(models)).toEqual([
      "deepseek",
      "flux",
      "sdxl",
      "kling", // video isn't customized
      "embed", // not in a category: untouched
    ]);
    expect(fallback).toEqual([]);
  });

  it("categories are independent", () => {
    const { models } = applyModelSelections(
      catalog,
      selections({ video: ["kling"] }),
    );
    expect(ids(models)).toEqual(ids(catalog));
  });

  it("falls back to every model of a category when none of the chosen ones is here", () => {
    // e.g. the chosen text model was switched off, or the tool needs vision.
    const { models, fallback } = applyModelSelections(
      catalog,
      selections({ text: ["retired"], image: ["flux"] }),
    );

    expect(ids(models)).toEqual(["gpt", "deepseek", "flux", "kling", "embed"]);
    expect(fallback).toEqual(["text"]);
  });

  it("doesn't report a fallback for categories the tool doesn't list", () => {
    const imageOnly = catalog.filter((m) => m.taskType === "image-generation");
    expect(
      applyModelSelections(imageOnly, selections({ text: ["retired"] }))
        .fallback,
    ).toEqual([]);
  });

  it("handles an empty catalog", () => {
    expect(applyModelSelections([], selections({ text: ["gpt"] }))).toEqual({
      models: [],
      fallback: [],
    });
  });
});

describe("effectiveSelection", () => {
  const category = ["a", "b", "c"];

  it("is every model when the category isn't customized", () => {
    expect(effectiveSelection(category, null)).toEqual(["a", "b", "c"]);
  });

  it("is the chosen active models, in catalog order", () => {
    expect(effectiveSelection(category, ["c", "gone", "a"])).toEqual([
      "a",
      "c",
    ]);
  });

  it("is every model when none of the chosen ones is active (like the menu)", () => {
    expect(effectiveSelection(category, ["gone"])).toEqual(["a", "b", "c"]);
  });
});

describe("toggleModelSelection", () => {
  const category = ["a", "b", "c"];

  it("leaving one out of 'all models' keeps the others", () => {
    expect(toggleModelSelection(category, null, "b", false)).toEqual([
      "a",
      "c",
    ]);
  });

  it("adding one keeps catalog order", () => {
    expect(toggleModelSelection(category, ["c"], "a", true)).toEqual([
      "a",
      "c",
    ]);
  });

  it("selecting every model goes back to 'all models' (null)", () => {
    expect(toggleModelSelection(category, ["a", "c"], "b", true)).toBeNull();
  });

  it("never leaves a category without a model", () => {
    expect(toggleModelSelection(category, ["b"], "b", false)).toEqual(["b"]);
    expect(toggleModelSelection(["only"], null, "only", false)).toBeNull();
  });

  it("keeps chosen models that are switched off for now", () => {
    expect(toggleModelSelection(category, ["a", "paused"], "c", true)).toEqual([
      "a",
      "c",
      "paused",
    ]);
  });

  it("from a fallback (no chosen model active) starts from every model", () => {
    expect(toggleModelSelection(category, ["paused"], "a", false)).toEqual([
      "b",
      "c",
      "paused",
    ]);
  });
});

describe("sameSelections", () => {
  it("compares every category, order included", () => {
    expect(sameSelections(ALL, { ...ALL })).toBe(true);
    expect(
      sameSelections(
        selections({ text: ["a", "b"] }),
        selections({ text: ["a", "b"] }),
      ),
    ).toBe(true);
    expect(
      sameSelections(
        selections({ text: ["a", "b"] }),
        selections({ text: ["b", "a"] }),
      ),
    ).toBe(false);
    expect(sameSelections(selections({ text: ["a"] }), ALL)).toBe(false);
    expect(
      sameSelections(
        selections({ video: ["a"] }),
        selections({ video: ["a", "b"] }),
      ),
    ).toBe(false);
  });
});

describe("favoritesFirst", () => {
  const catalog = [
    model("gpt", "text-generation"),
    model("deepseek", "text-generation"),
    model("claude", "text-generation"),
    model("flux", "image-generation"),
  ];
  const NONE = { text: [], image: [], video: [] };

  it("puts the favorites first, both parts in catalog order", () => {
    const { models, favoriteIds } = favoritesFirst(catalog, {
      ...NONE,
      text: ["claude", "deepseek"],
    });
    expect(ids(models)).toEqual(["deepseek", "claude", "gpt", "flux"]);
    expect([...favoriteIds]).toEqual(["deepseek", "claude"]);
  });

  it("a favorite only counts in its own category", () => {
    const { models, favoriteIds } = favoritesFirst(catalog, {
      ...NONE,
      image: ["gpt"],
    });
    expect(ids(models)).toEqual(ids(catalog));
    expect(favoriteIds.size).toBe(0);
  });

  it("ignores favorites that aren't in the menu", () => {
    expect(
      favoritesFirst(catalog, { ...NONE, text: ["retired"] }).favoriteIds.size,
    ).toBe(0);
  });
});

describe("toggleFavorite / sameFavorites", () => {
  it("adds at the end, removes anywhere, no duplicates", () => {
    expect(toggleFavorite(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleFavorite(["a", "b"], "a", true)).toEqual(["b", "a"]);
    expect(toggleFavorite(["a", "b"], "a", false)).toEqual(["b"]);
    expect(toggleFavorite([], "x", false)).toEqual([]);
  });

  it("compares every category, order included", () => {
    const a = { text: ["x"], image: [], video: [] };
    expect(sameFavorites(a, { text: ["x"], image: [], video: [] })).toBe(true);
    expect(sameFavorites(a, { text: [], image: [], video: [] })).toBe(false);
    expect(
      sameFavorites(
        { text: ["x", "y"], image: [], video: [] },
        { text: ["y", "x"], image: [], video: [] },
      ),
    ).toBe(false);
  });
});
