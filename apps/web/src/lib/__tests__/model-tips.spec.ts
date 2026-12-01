import { describe, expect, it } from "vitest";
import { modelBadges, modelUses, type TipModel } from "@/lib/model-tips";

const model = (overrides: Partial<TipModel> = {}): TipModel => ({
  modelId: "m",
  taskType: "text-generation",
  creditCost: 1,
  supportsVision: false,
  tags: [],
  ...overrides,
});

describe("modelUses", () => {
  it("reads the catalog tags, most telling first, at most two", () => {
    expect(
      modelUses(model({ tags: ["cheap", "fast", "long-context", "google"] })),
    ).toEqual(["fast", "longContext"]);
    expect(
      modelUses(model({ tags: ["cheap", "fast", "long-context"] }), 3),
    ).toEqual(["fast", "longContext", "budget"]);
  });

  it("treats high-quality and premium as the same use", () => {
    expect(modelUses(model({ tags: ["premium", "high-quality"] }))).toEqual([
      "quality",
    ]);
  });

  it("ignores tags that say nothing about the use (providers, 'video')", () => {
    expect(modelUses(model({ tags: ["openai", "video", "chat"] }))).toEqual([]);
  });

  it("is case-insensitive", () => {
    expect(modelUses(model({ tags: ["Fast"] }))).toEqual(["fast"]);
  });

  it("vision: text models read images, video models start from one", () => {
    expect(modelUses(model({ supportsVision: true, tags: ["fast"] }))).toEqual([
      "vision",
      "fast",
    ]);
    expect(
      modelUses(model({ taskType: "video-generation", supportsVision: true })),
    ).toEqual(["imageToVideo"]);
    // Image models: vision isn't a use of its own.
    expect(
      modelUses(model({ taskType: "image-generation", supportsVision: true })),
    ).toEqual([]);
  });

  it("doesn't repeat a use given by a tag and by a capability", () => {
    expect(
      modelUses(
        model({
          taskType: "video-generation",
          supportsVision: true,
          tags: ["image-to-video", "long-form"],
        }),
      ),
    ).toEqual(["imageToVideo", "longForm"]);
  });
});

describe("modelBadges", () => {
  const cheap = model({ modelId: "cheap", creditCost: 1, tags: ["fast"] });
  const mid = model({ modelId: "mid", creditCost: 4 });
  const best = model({ modelId: "best", creditCost: 12, tags: ["premium"] });

  it("marks the cheapest models and the quality-tagged ones", () => {
    const badges = modelBadges([cheap, mid, best]);
    expect(badges.get("cheap")).toEqual(["lowestCost"]);
    expect(badges.get("best")).toEqual(["topQuality"]);
    expect(badges.has("mid")).toBe(false);
  });

  it("a model can have both badges", () => {
    const both = model({
      modelId: "both",
      creditCost: 1,
      tags: ["high-quality"],
    });
    expect(modelBadges([both, mid]).get("both")).toEqual([
      "lowestCost",
      "topQuality",
    ]);
  });

  it("ties for the lowest cost all get the badge", () => {
    const twin = model({ modelId: "twin", creditCost: 1 });
    const badges = modelBadges([cheap, twin, mid]);
    expect(badges.get("cheap")).toEqual(["lowestCost"]);
    expect(badges.get("twin")).toEqual(["lowestCost"]);
  });

  it("no badge when it wouldn't tell the models apart", () => {
    // Same cost, every model tagged for quality.
    const a = model({ modelId: "a", creditCost: 3, tags: ["premium"] });
    const b = model({ modelId: "b", creditCost: 3, tags: ["high-quality"] });
    expect(modelBadges([a, b]).size).toBe(0);
  });

  it("no badge for a single model or an empty list", () => {
    expect(modelBadges([best]).size).toBe(0);
    expect(modelBadges([]).size).toBe(0);
  });
});
