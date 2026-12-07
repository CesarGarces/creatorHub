import { beforeEach, describe, expect, it } from "vitest";
import {
  MAX_VARIATIONS,
  selectEditSourceVariation,
  selectHasUnsavedHold,
  useGenerationStore,
  type PendingGeneration,
} from "@/store/generation.store";

const store = () => useGenerationStore.getState();

const pending = (
  overrides: Partial<PendingGeneration> = {},
): PendingGeneration => ({
  parentId: null,
  sourceKind: "text",
  prompt: "a cat",
  modelId: "model-a",
  width: 1280,
  height: 720,
  ...overrides,
});

/** Simulates a job finishing (socket / polling → revealing → ready). */
function complete(jobId: string, imageId: string, p?: PendingGeneration) {
  store().startGeneration("thumbnail-generator", jobId, p);
  store().setRevealing(`https://cdn/${imageId}.png`, imageId);
  store().setReady();
}

describe("generation store: variation history", () => {
  beforeEach(() => {
    useGenerationStore.setState(useGenerationStore.getInitialState(), true);
  });

  it("appends each result instead of wiping the history", () => {
    complete("j1", "img1", pending({ prompt: "first" }));
    complete("j2", "img2", pending({ prompt: "second" }));

    const { variations, activeVariationId } = store();
    expect(variations.map((v) => v.id)).toEqual(["img2", "img1"]);
    expect(variations.map((v) => v.number)).toEqual([2, 1]);
    expect(variations[0]).toMatchObject({
      prompt: "second",
      parentId: null,
      sourceKind: "text",
      modelId: "model-a",
    });
    expect(activeVariationId).toBe("img2");
  });

  it("reset() clears the job but keeps the history", () => {
    complete("j1", "img1", pending());
    store().reset();
    expect(store().status).toBe("IDLE");
    expect(store().variations).toHaveLength(1);
  });

  it("selecting a variation shows it and makes it the edit source", () => {
    complete("j1", "img1", pending({ width: 1024, height: 1024 }));
    complete("j2", "img2", pending());

    store().selectVariation("img1");

    const s = store();
    expect(s.status).toBe("READY");
    expect(s.resultUrl).toBe("https://cdn/img1.png");
    expect(s.resultId).toBe("img1");
    expect(s.activeVariationId).toBe("img1");
    expect(s.editSource).toEqual({ kind: "variation", variationId: "img1" });
    // The edit keeps the source framing.
    expect([s.width, s.height]).toEqual([1024, 1024]);
    expect(selectEditSourceVariation(s)?.id).toBe("img1");
  });

  it("can preview a variation without changing the edit source", () => {
    complete("j1", "img1", pending());
    complete("j2", "img2", pending());
    store().setReferenceImage("data:image/png;base64,AAA", "upload");

    store().selectVariation("img1", { edit: false });

    expect(store().activeVariationId).toBe("img1");
    expect(store().editSource).toEqual({
      kind: "upload",
      url: "data:image/png;base64,AAA",
    });
  });

  it("links an edit to its parent and continues the chain from the child", () => {
    complete("j1", "root", pending());
    store().selectVariation("root");

    complete(
      "j2",
      "child",
      pending({ parentId: "root", sourceKind: "variation", prompt: "red bg" }),
    );

    const child = store().variations.find((v) => v.id === "child")!;
    expect(child.parentId).toBe("root");
    expect(child.sourceKind).toBe("variation");
    expect(store().activeVariationId).toBe("child");
    expect(store().editSource).toEqual({
      kind: "variation",
      variationId: "child",
    });
  });

  it("branches from an earlier variation when the user goes back to it", () => {
    complete("j1", "root", pending());
    store().selectVariation("root");
    complete("j2", "a", pending({ parentId: "root", sourceKind: "variation" }));

    store().selectVariation("root"); // switch back
    complete("j3", "b", pending({ parentId: "root", sourceKind: "variation" }));

    const byId = Object.fromEntries(store().variations.map((v) => [v.id, v]));
    expect(byId.a!.parentId).toBe("root");
    expect(byId.b!.parentId).toBe("root");
    expect(store().variations).toHaveLength(3);
  });

  it("keeps a reference image as the source across attempts", () => {
    store().setReferenceImage("https://example.com/face.png", "url");
    complete("j1", "r1", pending({ sourceKind: "url" }));

    expect(store().editSource).toEqual({
      kind: "url",
      url: "https://example.com/face.png",
    });
    const r1 = store().variations[0]!;
    expect(r1.parentId).toBeNull();
    expect(r1.sourceKind).toBe("url");
  });

  it("editActiveVariation uses the canvas image as the source", () => {
    complete("j1", "img1", pending());
    expect(store().editSource).toBeNull();
    store().editActiveVariation();
    expect(store().editSource).toEqual({
      kind: "variation",
      variationId: "img1",
    });
  });

  it("startFresh ('Generar nuevo') clears canvas, source and prompt but keeps history", () => {
    complete("j1", "img1", pending());
    store().selectVariation("img1");
    store().setPrompt("old prompt");

    store().startFresh();

    const s = store();
    expect(s.status).toBe("IDLE");
    expect(s.resultUrl).toBeNull();
    expect(s.activeVariationId).toBeNull();
    expect(s.editSource).toBeNull();
    expect(s.prompt).toBe("");
    expect(s.variations).toHaveLength(1);
  });

  it("ignores selection while a generation is running", () => {
    complete("j1", "img1", pending());
    store().startGeneration("thumbnail-generator", "j2", pending());
    store().selectVariation("img1");
    expect(store().status).toBe("GENERATING");
    expect(store().activeVariationId).toBe("img1"); // unchanged from before
    store().startFresh();
    expect(store().status).toBe("GENERATING");
  });

  it("does not duplicate a result delivered twice (socket + polling)", () => {
    complete("j1", "img1", pending());
    store().setRevealing("https://cdn/img1.png", "img1");
    store().setReady();
    expect(store().variations).toHaveLength(1);
  });

  it("keeps the history bounded without dropping the chain being edited", () => {
    complete("j0", "root", pending());
    store().selectVariation("root");
    for (let i = 1; i <= MAX_VARIATIONS + 5; i++) {
      complete(`j${i}`, `t${i}`, pending());
      // keep editing "root": re-select it as the source each time
      useGenerationStore.setState({
        editSource: { kind: "variation", variationId: "root" },
      });
    }
    const ids = store().variations.map((v) => v.id);
    expect(ids).toHaveLength(MAX_VARIATIONS);
    expect(ids).toContain("root");
    expect(ids).not.toContain("t1");
  });

  it("clearVariations drops a variation source but keeps a reference", () => {
    complete("j1", "img1", pending());
    store().selectVariation("img1");
    store().clearVariations();
    expect(store().editSource).toBeNull();

    store().setReferenceImage("data:image/png;base64,AAA");
    store().clearVariations();
    expect(store().editSource?.kind).toBe("upload");
  });

  it("setFailed keeps the history and clears the pending request", () => {
    complete("j1", "img1", pending());
    store().startGeneration("thumbnail-generator", "j2", pending());
    store().setFailed("boom");
    expect(store().status).toBe("FAILED");
    expect(store().pending).toBeNull();
    expect(store().variations).toHaveLength(1);
  });
});

describe("generation store: temporary hold", () => {
  beforeEach(() => {
    useGenerationStore.setState(useGenerationStore.getInitialState(), true);
  });

  const ASSET = {
    id: "asset-1",
    url: "https://cdn/asset-1.png",
    prompt: "a cat",
    width: 1024,
    height: 1024,
  };

  it("tracks unsaved work: held variations or a result on its way", () => {
    expect(selectHasUnsavedHold(store())).toBe(false);
    store().startGeneration("thumbnail-generator", "j1", pending());
    expect(selectHasUnsavedHold(store())).toBe(true); // will be held
    store().setRevealing("https://cdn/img1.png", "img1");
    store().setReady();
    expect(selectHasUnsavedHold(store())).toBe(true);
  });

  it("'Save asset' clears the held session and shows the asset", () => {
    complete("j1", "img1", pending());
    complete("j2", "img2", pending());
    store().selectVariation("img1");
    const before = store().workflowId;

    store().completeSave(ASSET);

    const s = store();
    expect(s.variations).toEqual([]);
    expect(s.activeVariationId).toBeNull();
    expect(s.editSource).toBeNull();
    expect(s.savedAsset).toEqual(ASSET);
    expect(s.status).toBe("READY");
    expect(s.resultUrl).toBe(ASSET.url);
    expect(s.workflowId).not.toBe(before); // next generations: new session
    expect(s.nextVariationNumber).toBe(1);
    expect(selectHasUnsavedHold(s)).toBe(false);
  });

  it("keeps a reference image after saving (it is re-sent next time)", () => {
    store().setReferenceImage("data:image/png;base64,AAA");
    complete("j1", "img1", pending({ sourceKind: "upload" }));
    store().completeSave(ASSET);
    expect(store().editSource?.kind).toBe("upload");
  });

  it("continues from the saved asset in a new session", () => {
    store().completeSave(ASSET);
    store().editSavedAsset();
    expect(store().editSource).toEqual({
      kind: "asset",
      assetId: "asset-1",
      url: ASSET.url,
    });
    expect([store().width, store().height]).toEqual([1024, 1024]);
    // A new generation replaces the "saved" canvas.
    store().startGeneration("thumbnail-generator", "j9", pending());
    expect(store().savedAsset).toBeNull();
  });

  it("'Leave anyway' discards the session and starts a new one", () => {
    complete("j1", "img1", pending());
    store().selectVariation("img1");
    const before = store().workflowId;

    store().discardHold();

    const s = store();
    expect(s.variations).toEqual([]);
    expect(s.status).toBe("IDLE");
    expect(s.resultUrl).toBeNull();
    expect(s.editSource).toBeNull();
    expect(s.workflowId).not.toBe(before);
    expect(selectHasUnsavedHold(s)).toBe(false);
  });
});
