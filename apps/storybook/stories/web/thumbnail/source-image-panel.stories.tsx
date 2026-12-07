import { useEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import {
  SourceImagePanel,
  type SourceImagePanelProps,
} from "@/components/thumbnail/source-image-panel";
import { useThumbnailEditText } from "@/hooks/use-thumbnail-edit-text";
import { getLineage } from "@/lib/thumbnail/variation-tree";
import type { EditSource } from "@/store/generation.store";
import { withWebApp } from "../../../.storybook/decorators/web";
import { viewport } from "../../../.storybook/viewports";
import {
  REFERENCE_IMAGE,
  THUMBNAIL_VARIATIONS,
  VARIATION_HAT,
  VARIATION_NEON,
} from "../../fixtures/thumbnail";

/**
 * Keeps the edit source in local state so the story reacts like the page
 * does (upload, URL, remove, "Edit this image", lineage clicks), and feeds
 * the locale-aware copy from `useThumbnailEditText`.
 */
function InteractivePanel(args: SourceImagePanelProps) {
  const text = useThumbnailEditText();
  const [editSource, setEditSource] = useState<EditSource | null>(
    args.editSource,
  );
  const [strength, setStrength] = useState(args.strength);
  useEffect(() => setEditSource(args.editSource), [args.editSource]);
  useEffect(() => setStrength(args.strength), [args.strength]);

  const sourceVariation =
    editSource?.kind === "variation"
      ? (THUMBNAIL_VARIATIONS.find((v) => v.id === editSource.variationId) ??
        null)
      : null;

  return (
    <SourceImagePanel
      {...args}
      text={text}
      editSource={editSource}
      sourceVariation={sourceVariation}
      lineage={
        sourceVariation
          ? getLineage(THUMBNAIL_VARIATIONS, sourceVariation.id)
          : []
      }
      strength={strength}
      onStrengthChange={(value) => {
        setStrength(value);
        args.onStrengthChange(value);
      }}
      onReference={(url, kind) => {
        setEditSource({ kind, url });
        args.onReference(url, kind);
      }}
      onRemove={() => {
        setEditSource(null);
        args.onRemove();
      }}
      onEditActive={() => {
        if (args.activeVariation) {
          setEditSource({
            kind: "variation",
            variationId: args.activeVariation.id,
          });
        }
        args.onEditActive();
      }}
      onSelectVariation={(id) => {
        setEditSource({ kind: "variation", variationId: id });
        args.onSelectVariation(id);
      }}
    />
  );
}

const meta = {
  title: "Web/Thumbnail/SourceImagePanel",
  component: SourceImagePanel,
  decorators: [
    withWebApp,
    (Story) => (
      <div className="w-80 rounded-xl border border-border bg-surface p-4 sm:p-5">
        <Story />
      </div>
    ),
  ],
  render: (args) => <InteractivePanel {...args} />,
  parameters: {
    layout: "centered",
    docs: {
      description: {
        component:
          "Source of the next thumbnail generation (image-to-image). " +
          "Without a source it offers a dropzone (PNG/JPEG/WebP up to 10 MB), an https URL field and a one-click “Edit this image” for the variation on the canvas. " +
          "While editing a variation it shows the image, the edit chain (#1 → #3 → #4, each step clickable to branch from it) and how the selected model uses the source. " +
          "The strength slider only appears for img2img models (e.g. Stable Diffusion 3).",
      },
    },
  },
  argTypes: {
    editSource: {
      description:
        "Source of the next generation: `{ kind: 'variation', variationId }`, `{ kind: 'upload' | 'url', url }` or `null` (text-to-image).",
      control: "object",
    },
    sourceVariation: {
      description:
        "The variation being edited (derived from `editSource` in these stories).",
      control: false,
    },
    lineage: {
      description:
        "Chain from the oldest ancestor down to the source variation (derived in these stories).",
      control: false,
    },
    activeVariation: {
      description:
        "Variation on the canvas, offered as a one-click source (“Edit this image”).",
      control: "object",
    },
    editMode: {
      description:
        "How the selected model uses the source: `instruction` (edits following the prompt), `img2img` (denoising) or `null` (can't take images).",
      control: "inline-radio",
      options: ["instruction", "img2img", null],
    },
    showStrength: {
      description: "Show the strength slider (img2img models only).",
      control: "boolean",
    },
    strength: {
      description: "Denoising strength, 0.1 (keep) to 1 (replace).",
      control: { type: "range", min: 0.1, max: 1, step: 0.05 },
    },
    disabled: {
      description: "Locks every control while a generation runs.",
      control: "boolean",
    },
    text: {
      description:
        "Copy lookup from `useThumbnailEditText()` (provided by the story).",
      control: false,
    },
    onStrengthChange: {
      description: "The strength slider moved.",
      table: { category: "Events" },
    },
    onReference: {
      description:
        "An image was uploaded/dropped (`upload`) or a URL used (`url`).",
      table: { category: "Events" },
    },
    onRemove: {
      description: "Back to text-to-image.",
      table: { category: "Events" },
    },
    onEditActive: {
      description:
        "“Edit this image”: the canvas variation becomes the source.",
      table: { category: "Events" },
    },
    onSelectVariation: {
      description: "A step of the edit chain was clicked (branch from it).",
      table: { category: "Events" },
    },
    onSendToVideo: {
      description:
        "“Animate in video”: use the source image as a video's starting image.",
      table: { category: "Events" },
    },
  },
  args: {
    editSource: null,
    sourceVariation: null,
    lineage: [],
    activeVariation: null,
    editMode: null,
    showStrength: false,
    strength: 0.6,
    disabled: false,
    text: (key) => key,
    onStrengthChange: fn(),
    onReference: fn(),
    onRemove: fn(),
    onEditActive: fn(),
    onSelectVariation: fn(),
    onSendToVideo: fn(),
  },
} satisfies Meta<typeof SourceImagePanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No source yet: upload, drop, paste a URL. */
export const Empty: Story = {};

/** A result is on the canvas: one click turns it into the source. */
export const WithActiveVariation: Story = {
  args: { activeVariation: VARIATION_HAT },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /#4/ }));
    await expect(args.onEditActive).toHaveBeenCalled();
    // The panel now shows the variation being edited and its chain.
    await expect(
      canvas.getByRole("navigation").querySelectorAll("li"),
    ).toHaveLength(3);
  },
};

/** Editing variation #4 (edited from #3, itself edited from #1). */
export const EditingVariation: Story = {
  args: {
    editSource: { kind: "variation", variationId: VARIATION_HAT.id },
    activeVariation: VARIATION_HAT,
    editMode: "instruction",
  },
};

/** Canvas shows #5 while the edit source is still #4: both are offered. */
export const EditingWhilePreviewingAnother: Story = {
  args: {
    editSource: { kind: "variation", variationId: VARIATION_HAT.id },
    activeVariation: VARIATION_NEON,
    editMode: "instruction",
  },
};

/** Uploaded reference with an img2img model: strength slider shown. */
export const ReferenceWithStrength: Story = {
  args: {
    editSource: { kind: "upload", url: REFERENCE_IMAGE },
    editMode: "img2img",
    showStrength: true,
    strength: 0.45,
  },
};

/** Reference image taken from an https URL. */
export const UrlReference: Story = {
  args: {
    editSource: { kind: "url", url: REFERENCE_IMAGE },
    editMode: "instruction",
  },
};

/** Pasting a URL makes it the reference image. */
export const PasteUrl: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByRole("textbox"),
      "https://images.example.com/face.png",
    );
    await userEvent.click(canvas.getByRole("button", { name: /use|usar/i }));
    await expect(args.onReference).toHaveBeenCalledWith(
      "https://images.example.com/face.png",
      "url",
    );
  },
};

/** Everything is locked while a generation runs. */
export const Generating: Story = {
  args: {
    editSource: { kind: "variation", variationId: VARIATION_HAT.id },
    activeVariation: VARIATION_HAT,
    editMode: "instruction",
    disabled: true,
  },
};

export const Mobile: Story = {
  args: EditingVariation.args,
  globals: viewport("mobileSmall"),
};
