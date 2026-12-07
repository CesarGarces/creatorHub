import { useEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import {
  HoldStatusBar,
  type HoldStatusBarProps,
} from "@/components/thumbnail/hold-status-bar";
import { useThumbnailEditText } from "@/hooks/use-thumbnail-edit-text";
import { withWebApp } from "../../../.storybook/decorators/web";
import { viewport } from "../../../.storybook/viewports";
import { VARIATION_HAT } from "../../fixtures/thumbnail";

const SAVED = {
  id: "asset-1",
  url: VARIATION_HAT.url,
  prompt: VARIATION_HAT.prompt,
  width: 1280,
  height: 720,
};

/** Saving flips the bar to its "saved" state, like the page does. */
function InteractiveBar(args: HoldStatusBarProps) {
  const text = useThumbnailEditText();
  const [saved, setSaved] = useState(args.savedAsset);
  const [held, setHeld] = useState(args.heldCount);
  useEffect(() => setSaved(args.savedAsset), [args.savedAsset]);
  useEffect(() => setHeld(args.heldCount), [args.heldCount]);
  return (
    <HoldStatusBar
      {...args}
      text={text}
      heldCount={held}
      savedAsset={saved}
      onSave={() => {
        args.onSave();
        if (args.activeVariation) {
          setSaved(SAVED);
          setHeld(0);
        }
      }}
    />
  );
}

const meta = {
  title: "Web/Thumbnail/HoldStatusBar",
  component: HoldStatusBar,
  decorators: [
    withWebApp,
    (Story) => (
      <div className="w-full max-w-3xl">
        <Story />
      </div>
    ),
  ],
  render: (args) => <InteractiveBar {...args} />,
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Status of the thumbnail generator's temporary **hold**. Generated variations are not assets: they stay on hold (temporary storage) while the user iterates and are deleted when they leave without saving. " +
          "The bar counts them and offers **Save asset** for the variation on the canvas (the rest are discarded). After saving it confirms and links to the assets library.",
      },
    },
  },
  argTypes: {
    heldCount: {
      description: "Unsaved (held) variations in the session.",
      control: { type: "number", min: 0 },
    },
    activeVariation: {
      description: "Variation on the canvas — the one saved.",
      control: "object",
    },
    savedAsset: {
      description: "Asset saved from this session (shows the saved state).",
      control: "object",
    },
    saving: { description: "A save is in flight.", control: "boolean" },
    disabled: {
      description: "Blocks saving (e.g. while a generation runs).",
      control: "boolean",
    },
    assetsHref: {
      description: "Link to the assets library.",
      control: "text",
    },
    text: {
      description:
        "Copy lookup from `useThumbnailEditText()` (provided by the story).",
      control: false,
    },
    onSave: {
      description: "“Save asset” clicked.",
      table: { category: "Events" },
    },
    onEditSavedAsset: {
      description: "“Keep editing” the saved asset.",
      table: { category: "Events" },
    },
  },
  args: {
    heldCount: 6,
    activeVariation: VARIATION_HAT,
    savedAsset: null,
    saving: false,
    disabled: false,
    assetsHref: "/assets",
    text: (key) => key,
    onSave: fn(),
    onEditSavedAsset: fn(),
  },
} satisfies Meta<typeof HoldStatusBar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Six unsaved variations; #4 is on the canvas. */
export const OnHold: Story = {};

export const OneVariation: Story = { args: { heldCount: 1 } };

export const Saving: Story = { args: { saving: true } };

/** Saving is blocked while a generation runs. */
export const WhileGenerating: Story = { args: { disabled: true } };

/** Saved: confirmation with a link to the assets library. */
export const Saved: Story = { args: { heldCount: 0, savedAsset: SAVED } };

/** Clicking “Save #4 as asset” ends the hold. */
export const SaveFlow: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /#4/ }));
    await expect(args.onSave).toHaveBeenCalled();
    await expect(
      canvas.getByTestId("hold-status").getAttribute("data-state"),
    ).toBe("saved");
  },
};

/** Nothing generated yet: renders nothing. */
export const Empty: Story = { args: { heldCount: 0 } };

export const Mobile: Story = { globals: viewport("mobileSmall") };
