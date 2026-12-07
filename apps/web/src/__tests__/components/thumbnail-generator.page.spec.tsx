/**
 * Page-level flow of the thumbnail generator's iterative editing:
 * generate → pick a variation → the model switches to one that can edit →
 * the edit is sent with its parent → the result is linked in the history →
 * "Generar nuevo" starts over while keeping the history.
 *
 * The API, toasts and decorative/layout leaves are mocked; the page, the
 * real model selector and the store are exercised.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { renderWithProviders } from "../test-utils";

vi.setConfig({ testTimeout: 20_000 });

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/tools/thumbnail-generator",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ id: "thumbnail-generator" }),
}));
// Layout chrome and decoration: only the TopBar actions matter here.
vi.mock("@/components/layout/top-bar", () => ({
  TopBar: ({ actions }: { actions?: React.ReactNode }) => (
    <div data-testid="top-bar">{actions}</div>
  ),
}));
vi.mock("@/components/animations", () => ({
  LiquidEtherBackground: () => null,
}));
vi.mock("@/components/modals/upgrade-modal", () => ({
  UpgradeModal: () => null,
}));

import { toast } from "sonner";
import api from "@/lib/api";
import ThumbnailGeneratorPage from "@/app/(authed)/tools/[id]/page";
import { useGenerationStore } from "@/store/generation.store";
import { useVideoStore } from "@/store/video.store";
import { useCreditsStore } from "@/store/credits.store";
import { useAuthStore } from "@/store/auth.store";
import { useModelPreferencesStore } from "@/store/model-preferences.store";
import type { ModelOption } from "@/components/provider-select";

const apiMock = vi.mocked(api);

const TURBO: ModelOption = {
  id: "1",
  providerSlug: "siliconflow",
  modelId: "Tongyi-MAI/Z-Image-Turbo",
  displayName: "Z-Image Turbo",
  taskType: "image-generation",
  tier: "free",
  creditCost: 2,
  isActive: true,
  supportsStreaming: false,
  supportsVision: false,
  description: null,
  tags: ["fast"],
};
const KONTEXT: ModelOption = {
  ...TURBO,
  id: "2",
  modelId: "black-forest-labs/FLUX.1-Kontext-max",
  displayName: "FLUX Kontext Max",
  creditCost: 8,
  supportsVision: true,
  tags: ["image-editing"],
};

let models: ModelOption[] = [TURBO, KONTEXT];
let jobCounter = 0;

const store = () => useGenerationStore.getState();

const isDisabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled;

function generateButton() {
  return screen.getByTestId("thumbnail-generate");
}

function typePrompt(value: string) {
  const textarea = document.querySelector("textarea")!;
  fireEvent.change(textarea, { target: { value } });
}

/** The worker finished: what the socket / polling hook does. */
function finishJob(imageId: string) {
  act(() => {
    store().setRevealing(`https://cdn.test/${imageId}.png`, imageId);
    store().setReady();
  });
}

async function generate(prompt: string, imageId: string) {
  typePrompt(prompt);
  await waitFor(() => expect(isDisabled(generateButton())).toBe(false));
  fireEvent.click(generateButton());
  await waitFor(() => expect(store().status).toBe("GENERATING"));
  finishJob(imageId);
  await waitFor(() => expect(store().status).toBe("READY"));
}

function lastPayload() {
  return apiMock.post.mock.calls.at(-1)![1] as Record<string, unknown>;
}

function openDrawer() {
  fireEvent.click(screen.getByTestId("variations-toggle"));
  return screen.getByRole("dialog");
}

beforeEach(() => {
  vi.clearAllMocks();
  models = [TURBO, KONTEXT];
  jobCounter = 0;
  useGenerationStore.setState(useGenerationStore.getInitialState(), true);
  useAuthStore.setState({ user: null });
  useModelPreferencesStore.setState(
    useModelPreferencesStore.getInitialState(),
    true,
  );
  useCreditsStore.setState({ balance: 0, isHydrated: false });

  apiMock.get.mockImplementation(async (path: string) => {
    if (path === "/credits/balance")
      return {
        balance: 100,
        currentCredits: 100,
        purchasedCredits: 0,
        plan: "PRO",
      };
    if (path === "/tools") return [];
    if (path === "/ai/models") return models;
    throw new Error(`Unexpected GET ${path}`);
  });
  apiMock.post.mockImplementation(async (path: string) => {
    const save = /\/holds\/([^/]+)\/save$/.exec(path);
    if (save) {
      const heldCount = store().variations.length;
      return {
        success: true,
        data: {
          asset: {
            id: `asset-of-${save[1]}`,
            url: `https://cdn.test/assets/${save[1]}.png`,
            prompt: "saved",
            width: 1280,
            height: 720,
          },
          discarded: Math.max(0, heldCount - 1),
        },
      };
    }
    return { success: true, data: { jobId: `job-${++jobCounter}` } };
  });
  apiMock.delete.mockResolvedValue({ success: true, data: { discarded: 1 } });
  localStorage.clear();
});

describe("Thumbnail generator: iterative image-to-image editing", () => {
  it("continues editing a selected variation, linking the result to it", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));

    // Two text-to-image generations: the history keeps both.
    await generate("a cat on a skateboard", "img-1");
    expect(lastPayload()).not.toHaveProperty("parentImageId");
    await generate("a dog on a skateboard", "img-2");
    expect(store().variations.map((v) => v.id)).toEqual(["img-2", "img-1"]);

    // Pick variation #1 in the drawer.
    const drawer = openDrawer();
    fireEvent.click(
      within(drawer).getByRole("button", { name: /^Variation #1$/ }),
    );

    expect(store().activeVariationId).toBe("img-1");
    expect(store().editSource).toEqual({
      kind: "variation",
      variationId: "img-1",
    });
    expect(screen.getByTestId("active-variation-label").textContent).toMatch(
      /#1/,
    );

    // Z-Image Turbo can't edit: the page switches to Kontext, with undo.
    await waitFor(() => expect(store().aiProvider).toBe(KONTEXT.modelId));
    expect(toast.info).toHaveBeenCalledWith(
      expect.stringContaining("FLUX Kontext Max"),
      expect.objectContaining({ action: expect.any(Object) }),
    );

    // The edit is sent with the parent variation and the editing model.
    await generate("make the background red", "img-3");
    expect(lastPayload()).toMatchObject({
      prompt: "make the background red",
      provider: KONTEXT.modelId,
      parentImageId: "img-1",
    });
    expect(lastPayload()).not.toHaveProperty("sourceImageUrl");

    // The child is linked and becomes the source of the next edit.
    const child = store().variations.find((v) => v.id === "img-3")!;
    expect(child.parentId).toBe("img-1");
    expect(store().editSource).toEqual({
      kind: "variation",
      variationId: "img-3",
    });

    // Chained edit: parent is now #3.
    await generate("add a party hat", "img-4");
    expect(lastPayload()).toMatchObject({ parentImageId: "img-3" });

    // The drawer shows the tree: #4 under #3 under #1.
    const tree = openDrawer();
    const labels = within(tree)
      .getAllByRole("button", { name: /^Variation #\d+$/ })
      .map((b) => b.getAttribute("aria-label")!.match(/#(\d+)$/)![1]);
    expect(labels).toEqual(["2", "1", "3", "4"]);
    expect(within(tree).getByText(/#3/, { selector: "p" })).toBeTruthy();
  });

  it("'Generar nuevo' starts from scratch, keeps the history and restores the model", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    await generate("a cat", "img-1");

    act(() => store().selectVariation("img-1"));
    await waitFor(() => expect(store().aiProvider).toBe(KONTEXT.modelId));

    act(() => store().startFresh());

    expect(store().editSource).toBeNull();
    expect(store().activeVariationId).toBeNull();
    expect(store().variations).toHaveLength(1);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
  });

  it("marks models that can't edit as unavailable while a source is set", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    await generate("a cat", "img-1");
    act(() => store().selectVariation("img-1"));
    await waitFor(() => expect(store().aiProvider).toBe(KONTEXT.modelId));

    fireEvent.click(
      screen.getByRole("button", { name: /FLUX Kontext Max/, expanded: false }),
    );
    const listbox = screen.getByRole("listbox");
    const turbo = within(listbox).getByRole("option", {
      name: /Z-Image Turbo/,
    });
    const kontext = within(listbox).getByRole("option", {
      name: /FLUX Kontext Max/,
    });
    expect(isDisabled(turbo)).toBe(true);
    expect(turbo.getAttribute("data-incompatible")).toBe("true");
    expect(isDisabled(kontext)).toBe(false);
    expect(
      kontext.querySelector('[data-model-capability="image-to-image"]'),
    ).not.toBeNull();
  });

  it("warns and blocks editing when none of the user's models can edit", async () => {
    models = [TURBO];
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    await generate("a cat", "img-1");

    act(() => store().selectVariation("img-1"));
    typePrompt("make it blue");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Z-Image Turbo/);
    expect(isDisabled(generateButton())).toBe(true);
    expect(store().aiProvider).toBe(TURBO.modelId);

    // Removing the source goes back to text-to-image.
    fireEvent.click(within(alert).getAllByRole("button").at(-1)!);
    expect(store().editSource).toBeNull();
    await waitFor(() => expect(isDisabled(generateButton())).toBe(false));
  });

  it("sends an uploaded reference image as the source", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));

    act(() =>
      store().setReferenceImage("data:image/png;base64,UkVG", "upload"),
    );
    await waitFor(() => expect(store().aiProvider).toBe(KONTEXT.modelId));

    await generate("turn it into a poster", "img-ref");
    expect(lastPayload()).toMatchObject({
      sourceImageUrl: "data:image/png;base64,UkVG",
      provider: KONTEXT.modelId,
    });
    expect(lastPayload()).not.toHaveProperty("parentImageId");
    expect(store().variations[0]).toMatchObject({
      parentId: null,
      sourceKind: "upload",
    });
    // The reference stays the source for another attempt.
    expect(store().editSource?.kind).toBe("upload");
  });

  it("keeps the canvas and offers a compatible model when the API rejects the edit", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    await generate("a cat", "img-1");
    act(() => store().selectVariation("img-1"));
    await waitFor(() => expect(store().aiProvider).toBe(KONTEXT.modelId));

    apiMock.post.mockRejectedValueOnce(
      new Error(
        'Model "FLUX Kontext Max" does not support image-to-image editing.',
      ),
    );
    typePrompt("make it night");
    fireEvent.click(generateButton());

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(store().status).toBe("READY");
    expect(store().activeVariationId).toBe("img-1");
  });
});

describe("Thumbnail generator: temporary hold and leave guard", () => {
  function fireBeforeUnload() {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event;
  }

  it("keeps results on hold and saves only the chosen one as an asset", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));

    await generate("a cat", "img-1");
    await generate("a dog", "img-2");
    const workflowId = store().workflowId;
    expect(lastPayload()).toMatchObject({ workflowId });

    // Held, not saved: the bar says so and offers to save the active one.
    const bar = screen.getByTestId("hold-status");
    expect(bar.getAttribute("data-state")).toBe("held");
    expect(bar.textContent).toMatch(/2 variations on hold/);
    expect(fireBeforeUnload().defaultPrevented).toBe(true);

    act(() => store().selectVariation("img-1", { edit: false }));
    fireEvent.click(screen.getByTestId("save-asset"));

    // Others will be discarded: confirm first.
    const dialog = await screen.findByRole("dialog", {
      name: /Save variation #1\?/,
    });
    expect(dialog.textContent).toMatch(/other variation of this session/);
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Save and discard the rest/ }),
    );

    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith(
        "/tools/thumbnail-generator/holds/img-1/save",
        { discardOthers: true },
      ),
    );
    await waitFor(() => expect(store().savedAsset?.id).toBe("asset-of-img-1"));
    expect(store().variations).toEqual([]);
    expect(store().workflowId).not.toBe(workflowId);
    expect(screen.getByTestId("hold-status").getAttribute("data-state")).toBe(
      "saved",
    );
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringMatching(/Saved to your assets\. 1 unsaved/),
    );
    // Nothing unsaved left: leaving is free again.
    expect(fireBeforeUnload().defaultPrevented).toBe(false);
  });

  it("saves right away when there is only one variation", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    await generate("a cat", "img-1");
    fireEvent.click(screen.getByTestId("save-asset"));
    await waitFor(() => expect(store().savedAsset?.id).toBe("asset-of-img-1"));
    expect(screen.queryByRole("dialog", { name: /Save variation/ })).toBeNull();
  });

  it("asks before leaving: stay keeps everything, leave anyway discards the session", async () => {
    renderWithProviders(
      <>
        <a href="/assets">Assets</a>
        <ThumbnailGeneratorPage />
      </>,
    );
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    await generate("a cat", "img-1");
    await generate("a dog", "img-2");
    const workflowId = store().workflowId;

    // a) Stay on the page.
    fireEvent.click(screen.getByText("Assets"));
    let dialog = await screen.findByRole("dialog", {
      name: /haven't saved any asset yet/,
    });
    expect(dialog.textContent).toMatch(/2 unsaved variations/);
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Stay and save an asset/ }),
    );
    expect(router.push).not.toHaveBeenCalled();
    expect(store().variations).toHaveLength(2);
    expect(apiMock.delete).not.toHaveBeenCalled();

    // b) Leave anyway.
    fireEvent.click(screen.getByText("Assets"));
    dialog = await screen.findByRole("dialog", {
      name: /haven't saved any asset yet/,
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Leave and discard/ }),
    );
    expect(apiMock.delete).toHaveBeenCalledWith(
      `/tools/thumbnail-generator/workflows/${workflowId}`,
      { keepalive: true },
    );
    expect(store().variations).toEqual([]);
    expect(router.push).toHaveBeenCalledWith("/assets");
  });

  it("refresh/close: browser prompt, and the session is discarded on unload", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    await generate("a cat", "img-1");
    const workflowId = store().workflowId;

    expect(fireBeforeUnload().defaultPrevented).toBe(true);
    expect(apiMock.delete).not.toHaveBeenCalled(); // may still stay

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(apiMock.delete).toHaveBeenCalledWith(
      `/tools/thumbnail-generator/workflows/${workflowId}`,
      { keepalive: true },
    );
  });

  it("guards a running generation too (its result would be held)", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    typePrompt("a cat");
    await waitFor(() => expect(isDisabled(generateButton())).toBe(false));
    fireEvent.click(generateButton());
    await waitFor(() => expect(store().status).toBe("GENERATING"));
    expect(fireBeforeUnload().defaultPrevented).toBe(true);
  });

  it("'Clear history' discards the held session after confirming", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    await generate("a cat", "img-1");
    const workflowId = store().workflowId;

    const drawer = openDrawer();
    fireEvent.click(
      within(drawer).getByRole("button", { name: /Clear history/ }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: /Discard all variations/,
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Discard all/ }),
    );

    await waitFor(() =>
      expect(apiMock.delete).toHaveBeenCalledWith(
        `/tools/thumbnail-generator/workflows/${workflowId}`,
      ),
    );
    await waitFor(() => expect(store().variations).toEqual([]));
  });

  it("retries discards left pending by a previous visit", async () => {
    localStorage.setItem(
      "ch.thumbnail.pendingHoldDiscards",
      JSON.stringify(["wf-previous-1"]),
    );
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() =>
      expect(apiMock.delete).toHaveBeenCalledWith(
        "/tools/thumbnail-generator/workflows/wf-previous-1",
      ),
    );
  });
});

describe("Thumbnail generator: animate in video (image-to-video)", () => {
  beforeEach(() => {
    useVideoStore.setState(useVideoStore.getInitialState(), true);
  });

  it("sends the canvas variation to the video generator, keeping the hold", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    await generate("a cat", "img-1");
    await generate("a dog", "img-2");

    fireEvent.click(screen.getByTestId("canvas-send-to-video"));

    expect(useVideoStore.getState().source).toEqual({
      kind: "variation",
      heldImageId: "img-2",
      previewUrl: "https://cdn.test/img-2.png",
      variationNumber: 2,
      origin: "thumbnail-generator",
    });
    expect(router.push).toHaveBeenCalledWith("/tools/video-generator");
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringMatching(/sent to the video generator/i),
    );
    // Not a "leave and discard": the session on hold stays.
    expect(apiMock.delete).not.toHaveBeenCalled();
    expect(store().variations).toHaveLength(2);
    expect(screen.queryByRole("dialog", { name: /haven't saved/ })).toBeNull();
  });

  it("sends any variation from the Variaciones panel", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    await generate("a cat", "img-1");
    await generate("a dog", "img-2");

    const drawer = openDrawer();
    fireEvent.click(
      within(drawer).getByRole("button", { name: /Animate in video · #1$/ }),
    );
    expect(useVideoStore.getState().source).toMatchObject({
      kind: "variation",
      heldImageId: "img-1",
      variationNumber: 1,
    });
    expect(router.push).toHaveBeenCalledWith("/tools/video-generator");
  });

  it("sends a saved asset after 'Save asset'", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    await generate("a cat", "img-1");
    fireEvent.click(screen.getByTestId("save-asset"));
    await waitFor(() => expect(store().savedAsset?.id).toBe("asset-of-img-1"));

    fireEvent.click(screen.getByTestId("canvas-send-to-video"));
    expect(useVideoStore.getState().source).toMatchObject({
      kind: "asset",
      assetId: "asset-of-img-1",
    });
  });

  it("sends the reference image from the source panel", async () => {
    renderWithProviders(<ThumbnailGeneratorPage />);
    await waitFor(() => expect(store().aiProvider).toBe(TURBO.modelId));
    act(() => store().setReferenceImage("https://example.com/face.png", "url"));

    fireEvent.click(await screen.findByTestId("source-send-to-video"));
    expect(useVideoStore.getState().source).toMatchObject({
      kind: "url",
      url: "https://example.com/face.png",
    });
    expect(router.push).toHaveBeenCalledWith("/tools/video-generator");
  });
});
