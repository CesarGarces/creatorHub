import { describe, expect, it } from "vitest";
import {
  buildVariationRows,
  getLineage,
  pruneVariations,
  type Variation,
} from "@/lib/thumbnail/variation-tree";
import {
  compatibilityGap,
  getModelCapabilities,
  isModelLocked,
  pickCompatibleModel,
  type CapabilityModel,
} from "@/lib/thumbnail/model-capabilities";
import {
  THUMBNAIL_EDIT_COPY,
  fallbackCopy,
  formatCopy,
} from "@/lib/thumbnail/edit-copy";
import {
  isValidImageUrl,
  validateSourceFile,
} from "@/components/thumbnail/source-image-panel";

let clock = 0;
function v(id: string, parentId: string | null = null): Variation {
  clock += 1;
  return {
    id,
    url: `https://cdn/${id}.png`,
    imageId: id,
    parentId,
    prompt: id,
    modelId: null,
    sourceKind: parentId ? "variation" : "text",
    width: 1280,
    height: 720,
    createdAt: clock,
    number: clock,
  };
}

describe("variation tree", () => {
  it("nests edits under their parent, roots newest first", () => {
    const root1 = v("root1");
    const a = v("a", "root1");
    const root2 = v("root2");
    const b = v("b", "root1");
    const aa = v("aa", "a");
    // Store order is newest first.
    const rows = buildVariationRows([aa, b, root2, a, root1]);

    expect(rows.map((r) => [r.variation.id, r.depth])).toEqual([
      ["root2", 0],
      ["root1", 0],
      ["a", 1],
      ["aa", 2],
      ["b", 1],
    ]);
    expect(rows.find((r) => r.variation.id === "root1")!.childCount).toBe(2);
  });

  it("shows variations whose parent is gone as orphan roots", () => {
    const rows = buildVariationRows([v("child", "missing")]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ depth: 0, orphan: true });
  });

  it("never loops on cyclic data", () => {
    const x = { ...v("x"), parentId: "y" };
    const y = { ...v("y"), parentId: "x" };
    const rows = buildVariationRows([x, y]);
    expect(rows.map((r) => r.variation.id).sort()).toEqual(["x", "y"]);
    expect(getLineage([x, y], "x").map((n) => n.id)).toEqual(["y", "x"]);
  });

  it("returns the lineage from the oldest ancestor", () => {
    const root = v("root");
    const a = v("a", "root");
    const b = v("b", "a");
    expect(getLineage([b, a, root], "b").map((n) => n.id)).toEqual([
      "root",
      "a",
      "b",
    ]);
  });

  it("prunes the oldest variations but keeps protected chains", () => {
    const root = v("root");
    const old1 = v("old1");
    const old2 = v("old2");
    const child = v("child", "root");
    const pruned = pruneVariations([child, old2, old1, root], 2, ["child"]);
    expect(pruned.map((n) => n.id)).toEqual(["child", "root"]);
  });
});

describe("model capabilities", () => {
  const kontext: CapabilityModel = {
    providerSlug: "siliconflow",
    modelId: "black-forest-labs/FLUX.1-Kontext-max",
    taskType: "image-generation",
    tier: "pro",
  };
  const turbo: CapabilityModel = {
    providerSlug: "siliconflow",
    modelId: "Tongyi-MAI/Z-Image-Turbo",
    taskType: "image-generation",
    tier: "free",
  };
  const freeEditor: CapabilityModel = {
    providerSlug: "openrouter",
    modelId: "google/gemini-image",
    taskType: "image-generation",
    tier: "free",
    supportsVision: true,
  };

  it("prefers capabilities sent by the API", () => {
    const fromApi = {
      ...turbo,
      capabilities: { ...getModelCapabilities(turbo), imageToImage: true },
    };
    expect(getModelCapabilities(fromApi).imageToImage).toBe(true);
    expect(getModelCapabilities(turbo).imageToImage).toBe(false);
  });

  it("picks the first usable model that can edit", () => {
    expect(pickCompatibleModel([turbo, kontext], "imageToImage", "PRO")).toBe(
      kontext,
    );
    // Pro models are locked on the free plan.
    expect(pickCompatibleModel([turbo, kontext], "imageToImage", "FREE")).toBe(
      null,
    );
    expect(
      pickCompatibleModel([turbo, kontext, freeEditor], "imageToImage", "FREE"),
    ).toBe(freeEditor);
    expect(isModelLocked(kontext, "FREE")).toBe(true);
  });

  it("explains why editing is unavailable", () => {
    expect(compatibilityGap([turbo], "imageToImage", "PRO")).toBe("none");
    expect(compatibilityGap([turbo, kontext], "imageToImage", "FREE")).toBe(
      "locked",
    );
    expect(compatibilityGap([kontext], "imageToImage", "PRO")).toBeNull();
  });
});

describe("edit copy", () => {
  it("has every key in every locale", () => {
    const keys = Object.keys(THUMBNAIL_EDIT_COPY.en).sort();
    expect(Object.keys(THUMBNAIL_EDIT_COPY.es).sort()).toEqual(keys);
    expect(Object.keys(THUMBNAIL_EDIT_COPY.pt).sort()).toEqual(keys);
  });

  it("formats placeholders and falls back to English", () => {
    expect(formatCopy("Variación #{number}", { number: 3 })).toBe(
      "Variación #3",
    );
    expect(formatCopy("{missing} stays", {})).toBe("{missing} stays");
    expect(fallbackCopy("es-CO", "applyEdit")).toBe("Aplicar edición");
    expect(fallbackCopy("fr", "applyEdit")).toBe("Apply edit");
  });
});

describe("source image validation", () => {
  it("accepts PNG/JPEG/WebP up to the size limit", () => {
    expect(validateSourceFile({ type: "image/png", size: 1024 })).toBeNull();
    expect(validateSourceFile({ type: "image/gif", size: 1024 })).toBe(
      "fileInvalid",
    );
    expect(
      validateSourceFile({ type: "image/jpeg", size: 50 * 1024 * 1024 }),
    ).toBe("fileTooLarge");
  });

  it("only accepts https URLs", () => {
    expect(isValidImageUrl("https://example.com/a.png")).toBe(true);
    expect(isValidImageUrl("http://example.com/a.png")).toBe(false);
    expect(isValidImageUrl("not a url")).toBe(false);
  });
});
