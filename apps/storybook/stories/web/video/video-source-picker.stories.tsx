import { useEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import {
  VideoSourcePicker,
  type VideoSourcePickerProps,
} from "@/components/video/video-source-picker";
import { useVideoText } from "@/hooks/use-video-text";
import { withWebApp } from "../../../.storybook/decorators/web";
import { viewport } from "../../../.storybook/viewports";
import {
  SENT_ASSET,
  SENT_VARIATION,
  UPLOADED_IMAGE,
} from "../../fixtures/video";

/** Keeps the attached image in local state, like the video page's store. */
function InteractivePicker(args: VideoSourcePickerProps) {
  const text = useVideoText();
  const [source, setSource] = useState(args.source);
  const [error, setError] = useState(args.sourceError);
  useEffect(() => setSource(args.source), [args.source]);
  useEffect(() => setError(args.sourceError), [args.sourceError]);
  return (
    <VideoSourcePicker
      {...args}
      text={text}
      source={source}
      sourceError={error}
      onAttach={(next) => {
        setSource(next);
        setError(null);
        args.onAttach(next);
      }}
      onRemove={() => {
        setSource(null);
        setError(null);
        args.onRemove();
      }}
    />
  );
}

const meta = {
  title: "Web/Video/VideoSourcePicker",
  component: VideoSourcePicker,
  decorators: [
    withWebApp,
    (Story) => (
      <div className="w-80 rounded-xl border border-border bg-surface p-4 sm:p-5">
        <Story />
      </div>
    ),
  ],
  render: (args) => <InteractivePicker {...args} />,
  parameters: {
    layout: "centered",
    docs: {
      description: {
        component:
          "Starting image of the video generator (**image-to-video**). Accepts an upload (PNG/JPEG/WebP up to 10 MB), a public https URL, or an image sent from the thumbnail generator with “Animate in video” (a variation on hold or a saved asset). " +
          "It shows where the image came from; unsaved variations link back so they can be saved. When the API can't use the image (expired, discarded, invalid) the card says why and offers to choose another — the rest of the form is kept.",
      },
    },
  },
  argTypes: {
    source: {
      description:
        "Attached image: `{ kind: 'variation', heldImageId, previewUrl }`, `{ kind: 'asset', assetId, previewUrl }`, `{ kind: 'upload', dataUri }`, `{ kind: 'url', url }` or `null`.",
      control: "object",
    },
    sourceError: {
      description: "Why the API couldn't use the image, if it couldn't.",
      control: "text",
    },
    required: {
      description:
        "The selected model only works with a starting image (image-to-video only).",
      control: "boolean",
    },
    disabled: {
      description: "Locks the picker while a video is generated.",
      control: "boolean",
    },
    thumbnailsHref: {
      description: "Where “Back to thumbnails” goes.",
      control: "text",
    },
    text: {
      description: "Copy lookup from `useVideoText()` (provided by the story).",
      control: false,
    },
    onAttach: {
      description: "An image was uploaded, dropped or given by URL.",
      table: { category: "Events" },
    },
    onRemove: {
      description: "The image was removed (back to text-to-video).",
      table: { category: "Events" },
    },
  },
  args: {
    source: null,
    sourceError: null,
    required: false,
    disabled: false,
    thumbnailsHref: "/tools/thumbnail-generator",
    text: (key) => key,
    onAttach: fn(),
    onRemove: fn(),
  },
} satisfies Meta<typeof VideoSourcePicker>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No image: text-to-video, with the option to animate one. */
export const Empty: Story = {};

/** The model needs a starting image: the dropzone is highlighted. */
export const RequiredByModel: Story = { args: { required: true } };

/** Variation #4 sent from the thumbnail generator (still on hold). */
export const FromThumbnailVariation: Story = {
  args: { source: SENT_VARIATION },
};

/** A saved asset sent from the thumbnail generator. */
export const FromSavedAsset: Story = { args: { source: SENT_ASSET } };

export const Uploaded: Story = { args: { source: UPLOADED_IMAGE } };

/** The API couldn't use the image: say why, offer another. */
export const Unavailable: Story = {
  args: {
    source: SENT_VARIATION,
    sourceError:
      "The selected variation is no longer available (it expired or was discarded). Pick another image or generate it again.",
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert").textContent).toMatch(
      /no longer available/,
    );
    await userEvent.click(
      canvas.getAllByRole("button", {
        name: /choose another image|elegir otra|escolher outra/i,
      })[0]!,
    );
    await expect(args.onRemove).toHaveBeenCalled();
  },
};

/** Pasting a URL attaches it. */
export const PasteUrl: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByRole("textbox"),
      "https://images.example.com/cat.png",
    );
    await userEvent.click(canvas.getByRole("button", { name: /use|usar/i }));
    await expect(args.onAttach).toHaveBeenCalledWith({
      kind: "url",
      url: "https://images.example.com/cat.png",
    });
  },
};

export const Generating: Story = {
  args: { source: SENT_VARIATION, disabled: true },
};

export const Mobile: Story = {
  args: { source: SENT_VARIATION },
  globals: viewport("mobileSmall"),
};
