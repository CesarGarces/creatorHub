import { useEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import {
  ProviderSelect,
  type ModelOption,
  type ProviderSelectProps,
} from "@/components/provider-select";
import { useCreditsStore } from "@/store/credits.store";
import { seedWebSession, withWebApp } from "../../.storybook/decorators/web";
import { viewport } from "../../.storybook/viewports";
import {
  IMAGE_MODELS,
  MODEL_KONTEXT,
  MODEL_TURBO,
  TEXT_ONLY_IMAGE_MODELS,
} from "../fixtures/thumbnail";
import { VIDEO_MODELS, VIDEO_WAN_I2V } from "../fixtures/video";

const TEXT_MODELS: ModelOption[] = [
  {
    id: "t1",
    providerSlug: "siliconflow",
    modelId: "deepseek-ai/DeepSeek-V4-Flash",
    displayName: "DeepSeek V4 Flash",
    taskType: "text-generation",
    tier: "free",
    creditCost: 1,
    isActive: true,
    supportsStreaming: true,
    supportsVision: false,
    description: "Fast and cheap chat model",
    tags: ["fast", "cheap"],
  },
  {
    id: "t2",
    providerSlug: "openrouter",
    modelId: "anthropic/claude-3.5-sonnet",
    displayName: "Claude 3.5 Sonnet",
    taskType: "text-generation",
    tier: "pro",
    creditCost: 8,
    isActive: true,
    supportsStreaming: true,
    supportsVision: true,
    description: "Anthropic's most capable model",
    tags: ["high-quality"],
  },
];

/** Keeps the picked model, like a tool page does. */
function Controlled(args: ProviderSelectProps) {
  const [value, setValue] = useState(args.value);
  useEffect(() => setValue(args.value), [args.value]);
  return (
    <ProviderSelect
      {...args}
      value={value}
      onChange={(id, model) => {
        setValue(id);
        args.onChange(id, model);
      }}
    />
  );
}

async function openMenu(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByRole("button", { expanded: false }));
  return within(canvas.getByRole("listbox"));
}

const meta = {
  title: "Web/ProviderSelect",
  component: ProviderSelect,
  decorators: [
    withWebApp,
    (Story) => (
      <div className="w-80 min-h-[460px]">
        <Story />
      </div>
    ),
  ],
  beforeEach: () => seedWebSession(),
  render: (args) => <Controlled {...args} />,
  parameters: {
    layout: "centered",
    api: { "/ai/models": IMAGE_MODELS },
    docs: {
      description: {
        component:
          "AI model picker of the tools (`GET /ai/models` filtered by the tool's modes and the user's model preferences; favorites first). " +
          "Image models that accept a source image (image-to-image / editing) carry an **Editing** badge, from the model's capability metadata. " +
          "With `requiredCapability` (a source image is set) models without it stay listed but can't be picked, labelled “Text-to-image only”. " +
          "Pro models are locked on the free plan.",
      },
    },
  },
  argTypes: {
    toolModes: {
      description: "Modes of the tool (`image`, `text`, `chat`, `video`…).",
      control: "object",
    },
    value: { description: "Selected model id.", control: "text" },
    label: { description: "Accessible label of the list.", control: "text" },
    disabled: { description: "Disables the picker.", control: "boolean" },
    requireVision: {
      description: "Only list vision (multimodal) models.",
      control: "boolean",
    },
    requiredCapability: {
      description:
        "Capability the next request needs (`imageToImage` while a source image is set, `imageToVideo` while a video has a starting image): other models are disabled.",
      control: "inline-radio",
      options: [undefined, "imageToImage", "imageToVideo"],
    },
    emptyMessage: {
      description: "Text when no model matches.",
      control: "text",
    },
    className: { description: "Extra classes on the root.", control: "text" },
    onChange: {
      description: "A model was picked (also fires for the automatic default).",
      table: { category: "Events" },
    },
    onModelsChange: {
      description:
        "The models listed in the menu, so the tool can switch to a compatible one.",
      table: { category: "Events" },
    },
  },
  args: {
    toolModes: ["image"],
    value: MODEL_TURBO.modelId,
    label: "AI model",
    disabled: false,
    onChange: fn(),
    onModelsChange: fn(),
  },
} satisfies Meta<typeof ProviderSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Image models: the ones that can edit images carry the Editing badge. */
export const ImageModelsMenu: Story = {
  play: async ({ canvasElement }) => {
    const menu = await openMenu(canvasElement);
    const kontext = menu.getByRole("option", { name: /FLUX Kontext Max/ });
    await expect(
      kontext.querySelector('[data-model-capability="image-to-image"]'),
    ).not.toBeNull();
    const turbo = menu.getByRole("option", { name: /Z-Image Turbo/ });
    await expect(
      turbo.querySelector('[data-model-capability="image-to-image"]'),
    ).toBeNull();
  },
};

/**
 * A source image is set: text-to-image models are disabled with the
 * reason, editors stay available.
 */
export const RequiresImageToImage: Story = {
  args: { value: MODEL_KONTEXT.modelId, requiredCapability: "imageToImage" },
  play: async ({ canvasElement }) => {
    const menu = await openMenu(canvasElement);
    await expect(
      menu.getByRole("option", { name: /Z-Image Turbo/ }),
    ).toBeDisabled();
    await expect(
      menu.getByRole("option", { name: /Gemini 3.1 Flash Image/ }),
    ).toBeEnabled();
  },
};

/** Free plan: pro editors are locked too. */
export const RequiresImageToImageOnFreePlan: Story = {
  args: { requiredCapability: "imageToImage" },
  beforeEach: () => {
    useCreditsStore.setState({ plan: "FREE" });
  },
  play: async ({ canvasElement }) => {
    await openMenu(canvasElement);
  },
};

/** None of the listed models can edit images. */
export const NoEditingModels: Story = {
  args: { requiredCapability: "imageToImage" },
  parameters: { api: { "/ai/models": TEXT_ONLY_IMAGE_MODELS } },
  play: async ({ canvasElement }) => {
    await openMenu(canvasElement);
  },
};

/** Video models: which can start from an image, which need one. */
export const VideoModelsMenu: Story = {
  args: { toolModes: ["video"], value: VIDEO_MODELS[0]!.modelId },
  parameters: { api: { "/ai/models": VIDEO_MODELS } },
  play: async ({ canvasElement }) => {
    const menu = await openMenu(canvasElement);
    const i2v = menu.getByRole("option", { name: /Image-to-Video/ });
    await expect(
      i2v.querySelector('[data-model-capability="image-required"]'),
    ).not.toBeNull();
  },
};

/**
 * An image is attached in the video generator: text-to-video-only models
 * are disabled.
 */
export const VideoRequiresImageToVideo: Story = {
  args: {
    toolModes: ["video"],
    value: VIDEO_WAN_I2V.modelId,
    requiredCapability: "imageToVideo",
  },
  parameters: { api: { "/ai/models": VIDEO_MODELS } },
  play: async ({ canvasElement }) => {
    const menu = await openMenu(canvasElement);
    await expect(
      menu.getByRole("option", { name: /Text-to-Video/ }),
    ).toBeDisabled();
    await expect(menu.getByRole("option", { name: /Seedance/ })).toBeEnabled();
  },
};

/** Chat tools: no image capabilities involved. */
export const TextModels: Story = {
  args: { toolModes: ["chat"], value: TEXT_MODELS[0]!.modelId },
  parameters: { api: { "/ai/models": TEXT_MODELS } },
};

export const Empty: Story = {
  parameters: { api: { "/ai/models": [] } },
};

export const Mobile: Story = {
  globals: viewport("mobileSmall"),
  play: async ({ canvasElement }) => {
    await openMenu(canvasElement);
  },
};
