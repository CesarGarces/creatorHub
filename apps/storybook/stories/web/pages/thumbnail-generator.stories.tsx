import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { getRouter } from "@storybook/nextjs-vite/navigation.mock";
import { expect, userEvent, waitFor, within } from "storybook/test";
import ThumbnailGeneratorPage from "@/app/(authed)/tools/[id]/page";
import { useGenerationStore } from "@/store/generation.store";
import { useVideoStore } from "@/store/video.store";
import { seedWebSession, withWebApp } from "../../../.storybook/decorators/web";
import { viewport } from "../../../.storybook/viewports";
import {
  IMAGE_MODELS,
  MODEL_KONTEXT,
  MODEL_SD3,
  MODEL_TURBO,
  REFERENCE_IMAGE,
  TEXT_ONLY_IMAGE_MODELS,
  THUMBNAIL_VARIATIONS,
  VARIATION_CAT,
  VARIATION_DOG,
  VARIATION_HAT,
} from "../../fixtures/thumbnail";

/**
 * Signed-in session + a thumbnail session with six variations on hold
 * (#1 → #3 → #4 and #1 → #5 edits, #2 and a reference-based #6).
 */
function seedSession(opts: {
  model: string;
  providerSlug?: string;
  prompt?: string;
  variations?: boolean;
}) {
  seedWebSession();
  useVideoStore.setState(useVideoStore.getInitialState(), true);
  useGenerationStore.setState(useGenerationStore.getInitialState(), true);
  useGenerationStore.setState({
    ...(opts.variations !== false && {
      variations: THUMBNAIL_VARIATIONS,
      nextVariationNumber: THUMBNAIL_VARIATIONS.length + 1,
    }),
    aiProvider: opts.model,
    providerSlug: opts.providerSlug ?? "siliconflow",
    prompt: opts.prompt ?? "",
  });
}

const store = () => useGenerationStore.getState();

const SAVED_ASSET = {
  id: "asset-1",
  url: VARIATION_HAT.url,
  prompt: VARIATION_HAT.prompt,
  width: 1280,
  height: 720,
};

const meta = {
  title: "Web/Pages/Thumbnail generator",
  component: ThumbnailGeneratorPage,
  decorators: [withWebApp],
  parameters: {
    layout: "fullscreen",
    api: {
      "/ai/models": IMAGE_MODELS,
      "POST /tools/thumbnail-generator/generate": {
        success: true,
        data: { jobId: "job-1" },
      },
      [`POST /tools/thumbnail-generator/holds/${VARIATION_HAT.id}/save`]: {
        success: true,
        data: { asset: SAVED_ASSET, discarded: 5 },
      },
    },
    nextjs: {
      appDirectory: true,
      navigation: { pathname: "/tools/thumbnail-generator" },
    },
    docs: {
      description: {
        component:
          "The thumbnail generator page, end to end: iterative **image-to-image** editing (pick a variation, the model switches to one that can edit, each edit is linked to its parent), the temporary **hold** (variations are not assets until “Save asset”; leaving asks first and discards them) and **Animate in video** (sends the image to the video generator as its starting frame).",
      },
      story: { inline: false, iframeHeight: 900 },
    },
  },
} satisfies Meta<typeof ThumbnailGeneratorPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Editing variation #4 (edited from #3, from #1) with an editing model. */
export const EditingAVariation: Story = {
  beforeEach: () => {
    seedSession({
      model: MODEL_KONTEXT.modelId,
      prompt: "Make the title neon yellow",
    });
    store().selectVariation(VARIATION_HAT.id);
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId("active-variation-label"),
    ).toHaveTextContent(/#4/);
    // The edit chain of the source (not the top bar's breadcrumb).
    const chain = canvas.getByRole("navigation", {
      name: /edit history|historial de ediciones|histórico de edições/i,
    });
    await expect(within(chain).getAllByRole("listitem")).toHaveLength(3);
  },
};

/** The Variaciones panel: the history as a tree, temporary until saved. */
export const VariationsPanel: Story = {
  beforeEach: () => {
    seedSession({ model: MODEL_KONTEXT.modelId });
    store().selectVariation(VARIATION_HAT.id);
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId("variations-toggle"));
    const drawer = canvas.getByRole("dialog");
    await expect(
      await within(drawer).findAllByTestId("variation-send-to-video"),
    ).toHaveLength(THUMBNAIL_VARIATIONS.length);
  },
};

/**
 * Picking a variation while a text-to-image model is selected switches to
 * a model that can edit (with undo).
 */
export const AutoSwitchToEditingModel: Story = {
  beforeEach: () => {
    seedSession({ model: MODEL_TURBO.modelId, prompt: "Add sunglasses" });
    store().selectVariation(VARIATION_DOG.id, { edit: false });
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId("variations-toggle"));
    const drawer = canvas.getByRole("dialog");
    // The variation itself (not its "Animate in video · #1" action).
    await userEvent.click(
      await within(drawer).findByRole("button", { name: /^[^·]+#1$/ }),
    );
    await waitFor(() => expect(store().aiProvider).toBe(MODEL_KONTEXT.modelId));
    await expect(store().editSource).toEqual({
      kind: "variation",
      variationId: VARIATION_CAT.id,
    });
  },
};

/** While editing, text-to-image models are listed but can't be picked. */
export const ModelMenuWhileEditing: Story = {
  beforeEach: () => {
    seedSession({ model: MODEL_KONTEXT.modelId });
    store().selectVariation(VARIATION_HAT.id);
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", {
        name: /FLUX Kontext Max/,
        expanded: false,
      }),
    );
    const menu = within(canvas.getByRole("listbox"));
    await expect(
      menu.getByRole("option", { name: /Z-Image Turbo/ }),
    ).toBeDisabled();
  },
};

/** None of the user's models can edit: warning, generate disabled. */
export const NoCompatibleModel: Story = {
  parameters: { api: { "/ai/models": TEXT_ONLY_IMAGE_MODELS } },
  beforeEach: () => {
    seedSession({ model: MODEL_TURBO.modelId, prompt: "Make it red" });
    store().selectVariation(VARIATION_CAT.id);
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      /Z-Image Turbo/,
    );
    await expect(canvas.getByTestId("thumbnail-generate")).toBeDisabled();
  },
};

/** An edit in progress: the source stays visible behind the spinner. */
export const GeneratingAnEdit: Story = {
  beforeEach: () => {
    seedSession({
      model: MODEL_KONTEXT.modelId,
      prompt: "Add a party hat to the cat",
    });
    store().selectVariation(VARIATION_HAT.id);
    store().startGeneration("thumbnail-generator", "job-7", {
      parentId: VARIATION_HAT.id,
      sourceKind: "variation",
      prompt: "Add a party hat to the cat",
      modelId: MODEL_KONTEXT.modelId,
      width: 1280,
      height: 720,
    });
  },
};

/** Uploaded reference + an img2img model: strength slider. */
export const ReferenceImageWithStrength: Story = {
  beforeEach: () => {
    seedSession({
      model: MODEL_SD3.modelId,
      providerSlug: "stability-ai",
      prompt: "Turn my photo into a bold YouTube poster",
      variations: false,
    });
    useGenerationStore.setState({ strength: 0.55 });
    store().setReferenceImage(REFERENCE_IMAGE, "upload");
  },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole("slider")).toHaveValue(
      "0.55",
    );
  },
};

/** Six unsaved variations on hold: the bar offers to save the active one. */
export const HoldWithUnsavedVariations: Story = {
  beforeEach: () => {
    seedSession({ model: MODEL_KONTEXT.modelId });
    store().selectVariation(VARIATION_HAT.id, { edit: false });
  },
  play: async ({ canvasElement }) => {
    const bar = await within(canvasElement).findByTestId("hold-status");
    await expect(bar).toHaveAttribute("data-state", "held");
    await expect(bar).toHaveTextContent(/6/);
  },
};

/** “Save asset”: confirm that the other variations will be discarded. */
export const SaveAssetConfirm: Story = {
  beforeEach: HoldWithUnsavedVariations.beforeEach,
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId("save-asset"),
    );
    await within(document.body).findByRole("dialog", { name: /#4/ });
  },
};

/** Saving keeps #4 as an asset and ends the hold. */
export const SaveAsset: Story = {
  beforeEach: HoldWithUnsavedVariations.beforeEach,
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId("save-asset"),
    );
    const dialog = await within(document.body).findByRole("dialog", {
      name: /#4/,
    });
    const buttons = within(dialog).getAllByRole("button");
    await userEvent.click(buttons[buttons.length - 1]!); // confirm
    await waitFor(() => expect(store().savedAsset?.id).toBe("asset-1"));
    await expect(store().variations).toHaveLength(0);
    await expect(
      await within(canvasElement).findByTestId("hold-status"),
    ).toHaveAttribute("data-state", "saved");
  },
};

/** Leaving with unsaved variations (in-app link) asks first. */
export const LeaveWithoutSaving: Story = {
  beforeEach: HoldWithUnsavedVariations.beforeEach,
  play: async ({ canvasElement }) => {
    const links = await within(canvasElement).findAllByRole("link");
    // The breadcrumb back to the tools catalog.
    const tools = links.find((l) => l.getAttribute("href") === "/tools")!;
    await userEvent.click(tools);
    const dialog = await within(document.body).findByRole("dialog", {
      name: /haven't saved any asset|no has guardado ningún asset|não salvou nenhum asset/i,
    });
    await expect(dialog).toHaveTextContent(/6/);
    await expect(getRouter().push).not.toHaveBeenCalled();
  },
};

/** After saving: confirmation, link to the assets, keep editing. */
export const SavedAsset: Story = {
  beforeEach: () => {
    seedSession({ model: MODEL_KONTEXT.modelId });
    store().completeSave(SAVED_ASSET);
  },
};

/**
 * “Animate in video” on the canvas: the variation becomes the video's
 * starting image; the hold is kept (no leave dialog).
 */
export const AnimateInVideo: Story = {
  beforeEach: HoldWithUnsavedVariations.beforeEach,
  play: async ({ canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId("canvas-send-to-video"),
    );
    await expect(useVideoStore.getState().source).toMatchObject({
      kind: "variation",
      heldImageId: VARIATION_HAT.id,
      variationNumber: 4,
    });
    await expect(getRouter().push).toHaveBeenCalledWith(
      "/tools/video-generator",
    );
    await expect(store().variations).toHaveLength(THUMBNAIL_VARIATIONS.length);
  },
};

export const Mobile: Story = {
  beforeEach: HoldWithUnsavedVariations.beforeEach,
  globals: viewport("mobile"),
};
