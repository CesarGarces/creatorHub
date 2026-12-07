/**
 * Image-to-video in the video generator: an image sent from the thumbnail
 * generator (or uploaded) becomes the starting frame, the model selector
 * only allows models that can start from an image (switching automatically
 * when needed), and errors keep the user's image, prompt and history.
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
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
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
  usePathname: () => "/tools/video-generator",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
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
import api, { ApiError } from "@/lib/api";
import VideoGeneratorPage from "@/app/(authed)/tools/video-generator/page";
import { useVideoStore } from "@/store/video.store";
import { useCreditsStore } from "@/store/credits.store";
import { useAuthStore } from "@/store/auth.store";
import { useModelPreferencesStore } from "@/store/model-preferences.store";
import type { ModelOption } from "@/components/provider-select";
import type { VideoSourceAttachment } from "@/lib/video/video-source";

const apiMock = vi.mocked(api);

const base = {
  taskType: "video-generation",
  isActive: true,
  supportsStreaming: false,
  description: null,
  tags: ["video"],
};
const WAN_T2V: ModelOption = {
  ...base,
  id: "1",
  providerSlug: "siliconflow-video",
  modelId: "Wan-AI/Wan2.2-T2V-A14B",
  displayName: "Wan Text-to-Video",
  tier: "free",
  creditCost: 50,
  supportsVision: false,
};
const WAN_I2V: ModelOption = {
  ...WAN_T2V,
  id: "2",
  modelId: "Wan-AI/Wan2.2-I2V-A14B",
  displayName: "Wan Image-to-Video",
};

const SENT: VideoSourceAttachment = {
  kind: "variation",
  heldImageId: "held-4",
  previewUrl: "https://cdn.test/held-4.png",
  variationNumber: 4,
  origin: "thumbnail-generator",
};

let models: ModelOption[] = [WAN_T2V, WAN_I2V];
const store = () => useVideoStore.getState();
const generateButton = () =>
  screen.getByTestId("video-generate") as HTMLButtonElement;
const lastPayload = () =>
  apiMock.post.mock.calls.at(-1)![1] as Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  models = [WAN_T2V, WAN_I2V];
  useVideoStore.setState(useVideoStore.getInitialState(), true);
  useAuthStore.setState({ user: null });
  useModelPreferencesStore.setState(
    useModelPreferencesStore.getInitialState(),
    true,
  );
  useCreditsStore.setState({ balance: 0, isHydrated: false });
  apiMock.get.mockImplementation(async (path: string) => {
    if (path === "/credits/balance")
      return {
        balance: 1000,
        currentCredits: 1000,
        purchasedCredits: 0,
        plan: "PRO",
      };
    if (path === "/tools") return [];
    if (path === "/ai/models") return models;
    throw new Error(`Unexpected GET ${path}`);
  });
  apiMock.post.mockResolvedValue({
    success: true,
    data: { jobId: "job-1", mode: "image-to-video" },
  });
});

async function renderPage() {
  renderWithProviders(<VideoGeneratorPage />);
  await waitFor(() => expect(store().model).toBe(WAN_T2V.modelId));
  await waitFor(() => expect(useCreditsStore.getState().isHydrated).toBe(true));
}

describe("Video generator: text-to-video", () => {
  it("generates from a prompt without a source", async () => {
    await renderPage();
    expect(screen.queryByTestId("video-source")).toBeNull();
    fireEvent.change(screen.getByLabelText(/prompt/i), {
      target: { value: "a surfer at sunset" },
    });
    fireEvent.click(generateButton());
    await waitFor(() => expect(store().status).toBe("GENERATING"));
    expect(lastPayload()).toMatchObject({
      prompt: "a surfer at sunset",
      model: WAN_T2V.modelId,
    });
    expect(lastPayload()).not.toHaveProperty("source");
  });

  it("flags image-to-video-only models until an image is attached", async () => {
    await renderPage();
    act(() => store().setModel(WAN_I2V.modelId));
    fireEvent.change(screen.getByLabelText(/prompt/i), {
      target: { value: "waves" },
    });
    expect(screen.getByTestId("video-needs-image").textContent).toMatch(
      /Wan Image-to-Video needs a starting image/,
    );
    expect(generateButton().disabled).toBe(true);

    act(() => store().attachSource(SENT));
    await waitFor(() =>
      expect(screen.queryByTestId("video-needs-image")).toBeNull(),
    );
    expect(generateButton().disabled).toBe(false);
  });
});

describe("Video generator: image-to-video", () => {
  it("animates an image sent from thumbnails, switching to a compatible model", async () => {
    await renderPage();
    act(() => store().attachSource(SENT));

    // The text-only model can't start from an image: switched, with undo.
    await waitFor(() => expect(store().model).toBe(WAN_I2V.modelId));
    expect(toast.info).toHaveBeenCalledWith(
      expect.stringContaining("Wan Image-to-Video"),
      expect.objectContaining({ action: expect.any(Object) }),
    );

    const card = screen.getByTestId("video-source");
    expect(card.getAttribute("data-kind")).toBe("variation");
    expect(card.textContent).toMatch(/Variation #4 · Thumbnail generator/);
    expect(card.textContent).toMatch(/isn't saved yet/);
    // Motion prompt is optional.
    expect(screen.getByLabelText(/motion \(optional\)/i)).toBeTruthy();
    expect(generateButton().textContent).toMatch(/Animate image/);
    expect(generateButton().disabled).toBe(false);

    fireEvent.click(generateButton());
    await waitFor(() => expect(store().status).toBe("GENERATING"));
    expect(lastPayload()).toMatchObject({
      prompt: "",
      model: WAN_I2V.modelId,
      provider: "siliconflow-video",
      source: { kind: "variation", heldImageId: "held-4" },
    });
  });

  it("disables text-only models in the menu while an image is attached", async () => {
    await renderPage();
    act(() => store().attachSource(SENT));
    await waitFor(() => expect(store().model).toBe(WAN_I2V.modelId));

    fireEvent.click(
      screen.getByRole("button", {
        name: /Wan Image-to-Video/,
        expanded: false,
      }),
    );
    const listbox = screen.getByRole("listbox");
    const t2v = within(listbox).getByRole("option", {
      name: /Wan Text-to-Video/,
    });
    const i2v = within(listbox).getByRole("option", {
      name: /Wan Image-to-Video/,
    });
    expect((t2v as HTMLButtonElement).disabled).toBe(true);
    expect(t2v.textContent).toMatch(/Text-to-video only/);
    expect(
      i2v.querySelector('[data-model-capability="image-to-video"]'),
    ).not.toBeNull();
    expect(
      i2v.querySelector('[data-model-capability="image-required"]'),
    ).not.toBeNull();
  });

  it("removing the image restores the text-to-video model", async () => {
    await renderPage();
    act(() => store().attachSource(SENT));
    await waitFor(() => expect(store().model).toBe(WAN_I2V.modelId));
    act(() => store().clearSource());
    await waitFor(() => expect(store().model).toBe(WAN_T2V.modelId));
  });

  it("warns when none of the user's models can start from an image", async () => {
    models = [WAN_T2V];
    await renderPage();
    act(() => store().attachSource(SENT));
    const warning = await screen.findByTestId("video-model-warning");
    expect(warning.textContent).toMatch(/can't start from an image/);
    expect(generateButton().disabled).toBe(true);
    expect(store().model).toBe(WAN_T2V.modelId);
  });

  it("an unusable image keeps everything and says why", async () => {
    await renderPage();
    act(() => store().attachSource(SENT));
    await waitFor(() => expect(store().model).toBe(WAN_I2V.modelId));
    fireEvent.change(screen.getByLabelText(/motion/i), {
      target: { value: "slow zoom" },
    });
    apiMock.post.mockRejectedValueOnce(
      new ApiError(
        404,
        "The selected variation is no longer available (it expired or was discarded). Pick another image or generate it again.",
      ),
    );
    fireEvent.click(generateButton());

    await waitFor(() =>
      expect(
        screen.getByTestId("video-source").getAttribute("data-invalid"),
      ).toBe("true"),
    );
    expect(screen.getByRole("alert").textContent).toMatch(
      /no longer available/,
    );
    // Nothing lost, nothing "failed".
    expect(store().status).toBe("IDLE");
    expect(store().source).toEqual(SENT);
    expect(store().prompt).toBe("slow zoom");
    expect(generateButton().disabled).toBe(true);

    // Choose another image.
    fireEvent.click(
      screen.getAllByRole("button", { name: /choose another image/i })[0]!,
    );
    expect(store().source).toBeNull();
    expect(store().sourceError).toBeNull();
  });

  it("model errors from the API offer a compatible model without failing", async () => {
    await renderPage();
    act(() => store().attachSource(SENT));
    await waitFor(() => expect(store().model).toBe(WAN_I2V.modelId));
    apiMock.post.mockRejectedValueOnce(
      new ApiError(
        400,
        'Model "Wan Image-to-Video" can\'t start from an image (image-to-video).',
      ),
    );
    fireEvent.click(generateButton());
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(store().status).toBe("IDLE");
    expect(store().source).toEqual(SENT);
  });

  it("a failed generation shows retry and keeps the image and prompt", async () => {
    await renderPage();
    act(() => store().attachSource(SENT));
    await waitFor(() => expect(store().model).toBe(WAN_I2V.modelId));
    fireEvent.click(generateButton());
    await waitFor(() => expect(store().status).toBe("GENERATING"));

    act(() => store().setFailed("The provider is busy."));
    expect(await screen.findByText("The provider is busy.")).toBeTruthy();
    expect(store().source).toEqual(SENT);

    fireEvent.click(screen.getByRole("button", { name: /try ?again/i }));
    await waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(2));
    expect(lastPayload()).toMatchObject({
      source: { kind: "variation", heldImageId: "held-4" },
    });
  });

  it("accepts an uploaded image as the source", async () => {
    await renderPage();
    const file = new File([new Uint8Array([137, 80, 78, 71])], "cat.png", {
      type: "image/png",
    });
    fireEvent.change(screen.getByTestId("video-source-file"), {
      target: { files: [file] },
    });
    await waitFor(() => expect(store().source?.kind).toBe("upload"));
    await waitFor(() => expect(store().model).toBe(WAN_I2V.modelId));
    fireEvent.click(generateButton());
    await waitFor(() =>
      expect(lastPayload().source).toMatchObject({
        kind: "upload",
        dataUri: expect.stringMatching(/^data:image\/png;base64,/),
      }),
    );
  });
});
