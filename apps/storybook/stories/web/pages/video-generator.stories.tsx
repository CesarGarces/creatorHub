import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import VideoGeneratorPage from "@/app/(authed)/tools/video-generator/page";
import { useVideoStore } from "@/store/video.store";
import { seedWebSession, withWebApp } from "../../../.storybook/decorators/web";
import { viewport } from "../../../.storybook/viewports";
import {
  SENT_VARIATION,
  UPLOADED_IMAGE,
  VIDEO_MODELS,
  VIDEO_WAN_I2V,
  VIDEO_WAN_T2V,
} from "../../fixtures/video";

function seedVideo(opts: {
  model: string;
  withSource?: boolean;
  prompt?: string;
}) {
  seedWebSession();
  useVideoStore.setState(useVideoStore.getInitialState(), true);
  useVideoStore.setState({
    model: opts.model,
    aiProvider: "siliconflow-video",
    prompt: opts.prompt ?? "",
  });
  if (opts.withSource) useVideoStore.getState().attachSource(SENT_VARIATION);
}

const store = () => useVideoStore.getState();

const meta = {
  title: "Web/Pages/Video generator",
  component: VideoGeneratorPage,
  decorators: [withWebApp],
  parameters: {
    layout: "fullscreen",
    api: {
      "/ai/models": VIDEO_MODELS,
      "POST /tools/video-generator/generate": {
        success: true,
        data: {
          jobId: "job-1",
          mode: "image-to-video",
          sourceKind: "variation",
        },
      },
    },
    nextjs: {
      appDirectory: true,
      navigation: { pathname: "/tools/video-generator" },
    },
    docs: {
      description: {
        component:
          "The video generator page with **image-to-video**: a starting image (sent from the thumbnail generator with “Animate in video”, uploaded or from a URL), an optional motion prompt, and a model selector that only allows models able to start from an image — switching automatically when needed. Errors keep the image, prompt and history.",
      },
      story: { inline: false, iframeHeight: 900 },
    },
  },
} satisfies Meta<typeof VideoGeneratorPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Text-to-video: no starting image. */
export const TextToVideo: Story = {
  beforeEach: () =>
    seedVideo({ model: VIDEO_WAN_T2V.modelId, prompt: "Waves at sunset" }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByTestId("video-source")).toBeNull();
    await waitFor(() =>
      expect(canvas.getByTestId("video-generate")).toBeEnabled(),
    );
  },
};

/**
 * Arrives from “Animate in video” with a text-only model selected: switches
 * to a model that can animate images (with undo).
 */
export const SentFromThumbnails: Story = {
  beforeEach: () =>
    seedVideo({ model: VIDEO_WAN_T2V.modelId, withSource: true }),
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(store().model).toBe(VIDEO_WAN_I2V.modelId));
    const card = await within(canvasElement).findByTestId("video-source");
    await expect(card).toHaveAttribute("data-kind", "variation");
    await expect(card).toHaveTextContent(/#4/);
  },
};

/** Ready to animate: motion prompt and an image-to-video model. */
export const ReadyToAnimate: Story = {
  beforeEach: () =>
    seedVideo({
      model: VIDEO_WAN_I2V.modelId,
      withSource: true,
      prompt: "Slow zoom in while the cat rolls forward",
    }),
};

/** Generating sends the image reference and the motion prompt. */
export const AnimateImage: Story = {
  beforeEach: ReadyToAnimate.beforeEach,
  play: async ({ canvasElement }) => {
    const button = await within(canvasElement).findByTestId("video-generate");
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await waitFor(() => expect(store().status).toBe("GENERATING"));
    await expect(store().source).toEqual(SENT_VARIATION);
  },
};

/** With an image attached, text-only models can't be picked. */
export const ModelMenuWithImage: Story = {
  beforeEach: () =>
    seedVideo({ model: VIDEO_WAN_I2V.modelId, withSource: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", {
        name: /Image-to-Video/,
        expanded: false,
      }),
    );
    const menu = within(canvas.getByRole("listbox"));
    await expect(
      menu.getByRole("option", { name: /Text-to-Video/ }),
    ).toBeDisabled();
    await expect(menu.getByRole("option", { name: /Seedance/ })).toBeEnabled();
  },
};

/** The image can't be used (expired / discarded): say why, keep the rest. */
export const SourceUnavailable: Story = {
  beforeEach: () => {
    seedVideo({
      model: VIDEO_WAN_I2V.modelId,
      withSource: true,
      prompt: "Slow zoom in",
    });
    store().setSourceError(
      "The selected variation is no longer available (it expired or was discarded). Pick another image or generate it again.",
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId("video-source")).toHaveAttribute(
      "data-invalid",
      "true",
    );
    await expect(canvas.getByTestId("video-generate")).toBeDisabled();
    await expect(store().prompt).toBe("Slow zoom in");
  },
};

/** An image-to-video-only model without an image. */
export const ModelNeedsImage: Story = {
  beforeEach: () =>
    seedVideo({ model: VIDEO_WAN_I2V.modelId, prompt: "Waves at sunset" }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId("video-needs-image"),
    ).toHaveTextContent(/Image-to-Video/);
    await expect(canvas.getByTestId("video-generate")).toBeDisabled();
  },
};

/** None of the user's video models can start from an image. */
export const NoImageToVideoModel: Story = {
  parameters: { api: { "/ai/models": [VIDEO_WAN_T2V] } },
  beforeEach: () =>
    seedVideo({ model: VIDEO_WAN_T2V.modelId, withSource: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId("video-model-warning"),
    ).toBeInTheDocument();
    await expect(canvas.getByTestId("video-generate")).toBeDisabled();
  },
};

/** An uploaded image as the starting frame. */
export const UploadedImage: Story = {
  beforeEach: () => {
    seedVideo({ model: VIDEO_WAN_I2V.modelId });
    store().attachSource(UPLOADED_IMAGE);
  },
};

/** Generating from the image: it stays visible behind the spinner. */
export const GeneratingFromImage: Story = {
  beforeEach: () => {
    seedVideo({
      model: VIDEO_WAN_I2V.modelId,
      withSource: true,
      prompt: "Slow zoom in",
    });
    store().startGeneration("video-generator", "job-1");
  },
};

/** A failed generation offers retry and keeps the image and prompt. */
export const GenerationFailed: Story = {
  beforeEach: () => {
    seedVideo({
      model: VIDEO_WAN_I2V.modelId,
      withSource: true,
      prompt: "Slow zoom in",
    });
    store().startGeneration("video-generator", "job-1");
    store().setFailed(
      "The request took too long. The provider might be busy. Your credits are safe. Shall we try again?",
    );
  },
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByText(/provider might be busy/);
    await expect(store().source).toEqual(SENT_VARIATION);
    await expect(store().prompt).toBe("Slow zoom in");
  },
};

export const Mobile: Story = {
  beforeEach: ReadyToAnimate.beforeEach,
  globals: viewport("mobile"),
};
