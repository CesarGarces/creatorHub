import { useEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import {
  VariationsDrawer,
  type VariationsDrawerProps,
} from "@/components/thumbnail/variations-drawer";
import { SourceImagePanel } from "@/components/thumbnail/source-image-panel";
import { useThumbnailEditText } from "@/hooks/use-thumbnail-edit-text";
import { getLineage } from "@/lib/thumbnail/variation-tree";
import {
  selectEditSourceVariation,
  useGenerationStore,
} from "@/store/generation.store";
import { withWebApp } from "../../../.storybook/decorators/web";
import { viewport } from "../../../.storybook/viewports";
import {
  THUMBNAIL_VARIATIONS,
  VARIATION_CAT,
  VARIATION_HAT,
  VARIATION_NEON,
} from "../../fixtures/thumbnail";

/** Drawer with its selection kept in local state (clicks select). */
function InteractiveDrawer(args: VariationsDrawerProps) {
  const text = useThumbnailEditText();
  const [activeId, setActiveId] = useState(args.activeId);
  const [editingId, setEditingId] = useState(args.editingId);
  const [variations, setVariations] = useState(args.variations);
  useEffect(() => setActiveId(args.activeId), [args.activeId]);
  useEffect(() => setEditingId(args.editingId), [args.editingId]);
  useEffect(() => setVariations(args.variations), [args.variations]);

  return (
    <VariationsDrawer
      {...args}
      text={text}
      variations={variations}
      activeId={activeId}
      editingId={editingId}
      onSelect={(id) => {
        // Selecting shows the variation and continues editing from it.
        setActiveId(id);
        setEditingId(id);
        args.onSelect(id);
      }}
      onClear={() => {
        setVariations([]);
        args.onClear();
      }}
    />
  );
}

/**
 * The drawer, the canvas and the source panel wired to the real generation
 * store — what the thumbnail page does: picking a variation shows it and
 * makes it the source of the next edit, with its chain.
 */
function EditingSession() {
  const text = useThumbnailEditText();
  const [open, setOpen] = useState(true);
  const state = useGenerationStore();
  const active =
    state.variations.find((v) => v.id === state.activeVariationId) ?? null;
  const source = selectEditSourceVariation(state);

  return (
    <div className="flex min-h-[640px] w-full flex-col gap-4 bg-bg p-4 lg:flex-row">
      <div className="w-full shrink-0 rounded-xl border border-border bg-surface p-4 lg:w-80">
        <SourceImagePanel
          text={text}
          editSource={state.editSource}
          sourceVariation={source}
          lineage={source ? getLineage(state.variations, source.id) : []}
          activeVariation={active}
          editMode="instruction"
          showStrength={false}
          strength={state.strength}
          onStrengthChange={state.setStrength}
          onReference={state.setReferenceImage}
          onRemove={state.clearEditSource}
          onEditActive={state.editActiveVariation}
          onSelectVariation={(id) => state.selectVariation(id)}
        />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-3">
        {active ? (
          <img
            src={active.url}
            alt={active.prompt}
            data-testid="canvas-image"
            className="w-full max-w-2xl rounded-xl border border-border"
          />
        ) : null}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg border border-border px-3 py-1.5 text-sm text-text-muted hover:border-primary/50"
        >
          {text("variationsHint")}
        </button>
      </div>
      <VariationsDrawer
        open={open}
        onClose={() => setOpen(false)}
        variations={state.variations}
        activeId={state.activeVariationId}
        editingId={source?.id ?? null}
        onSelect={(id) => {
          state.selectVariation(id);
          setOpen(false);
        }}
        onClear={state.clearVariations}
        text={text}
      />
    </div>
  );
}

const meta = {
  title: "Web/Thumbnail/VariationsDrawer",
  component: VariationsDrawer,
  decorators: [withWebApp],
  render: (args) => <InteractiveDrawer {...args} />,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "“Variaciones” panel of the thumbnail generator: the session history as a tree. " +
          "Root generations are listed newest first; each edit sits under the variation it was made from (“From #n”, or “From reference” for uploads). " +
          "**Active** marks the image on the canvas, **Editing** the source of the next edit. Clicking a variation shows it and continues editing from it, so going back to an earlier one starts a new branch. " +
          "Selection is locked while a generation runs.",
      },
      story: { inline: false, iframeHeight: 720 },
    },
  },
  argTypes: {
    open: { description: "Drawer visibility.", control: "boolean" },
    variations: {
      description:
        "Session history, newest first (`Variation[]`: id, url, parentId, prompt, sourceKind, number…).",
      control: "object",
    },
    activeId: {
      description: "Variation shown on the canvas.",
      control: "text",
    },
    editingId: {
      description: "Variation the next generation edits.",
      control: "text",
    },
    disabled: {
      description: "Blocks selection while a generation runs.",
      control: "boolean",
    },
    text: {
      description:
        "Copy lookup from `useThumbnailEditText()` (provided by the story).",
      control: false,
    },
    onSelect: {
      description: "A variation was picked.",
      table: { category: "Events" },
    },
    onClose: {
      description: "Close button or backdrop.",
      table: { category: "Events" },
    },
    onClear: {
      description: "“Clear history”.",
      table: { category: "Events" },
    },
    onSendToVideo: {
      description:
        "“Animate in video”: use the variation as a video's starting image.",
      table: { category: "Events" },
    },
  },
  args: {
    open: true,
    variations: THUMBNAIL_VARIATIONS,
    activeId: VARIATION_HAT.id,
    editingId: VARIATION_HAT.id,
    disabled: false,
    text: (key) => key,
    onSelect: fn(),
    onClose: fn(),
    onClear: fn(),
    onSendToVideo: fn(),
  },
} satisfies Meta<typeof VariationsDrawer>;

export default meta;
type Story = StoryObj<typeof meta>;

/** #4 (from #3, from #1) is on the canvas and being edited; #5 branches from #1. */
export const BranchingHistory: Story = {};

/** Picking #1 makes it active and the new edit source. */
export const SelectVariation: Story = {
  play: async ({ canvasElement, args }) => {
    const drawer = within(canvasElement).getByRole("dialog");
    // The variation itself (not its "Animate in video · #1" action).
    const first = within(drawer).getByRole("button", { name: /^[^·]+#1$/ });
    await userEvent.click(first);
    await expect(args.onSelect).toHaveBeenCalledWith(VARIATION_CAT.id);
    await expect(first).toHaveAttribute("aria-pressed", "true");
  },
};

/** Previewing #5 while the edit source is still #4. */
export const PreviewingAnotherVariation: Story = {
  args: { activeId: VARIATION_NEON.id, editingId: VARIATION_HAT.id },
};

/** Locked while a generation runs. */
export const Generating: Story = { args: { disabled: true } };

/** “Animate in video” on a variation sends it to the video generator. */
export const AnimateInVideo: Story = {
  play: async ({ canvasElement, args }) => {
    const drawer = within(canvasElement).getByRole("dialog");
    await userEvent.click(
      within(drawer).getByRole("button", { name: /· #4$/ }),
    );
    await expect(args.onSendToVideo).toHaveBeenCalledWith(VARIATION_HAT.id);
  },
};

export const Empty: Story = { args: { variations: [] } };

export const Mobile: Story = { globals: viewport("mobile") };

/**
 * Drawer + canvas + source panel on the real store: pick a variation and
 * watch the canvas, the “Editing” badge and the edit chain follow.
 */
export const WiredToStore: Story = {
  render: () => <EditingSession />,
  beforeEach: () => {
    useGenerationStore.setState(useGenerationStore.getInitialState(), true);
    useGenerationStore.setState({
      variations: THUMBNAIL_VARIATIONS,
      nextVariationNumber: THUMBNAIL_VARIATIONS.length + 1,
    });
    useGenerationStore.getState().selectVariation(VARIATION_HAT.id);
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const drawer = canvas.getByRole("dialog");
    await userEvent.click(within(drawer).getByRole("button", { name: /#1$/ }));
    const state = useGenerationStore.getState();
    await expect(state.activeVariationId).toBe(VARIATION_CAT.id);
    await expect(state.editSource).toEqual({
      kind: "variation",
      variationId: VARIATION_CAT.id,
    });
    await expect(canvas.getByTestId("canvas-image")).toHaveAttribute(
      "src",
      VARIATION_CAT.url,
    );
  },
};
