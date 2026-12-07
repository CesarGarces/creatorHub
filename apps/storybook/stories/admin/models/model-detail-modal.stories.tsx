import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";
import { ModelDetailModal } from "@admin/components/models/model-detail-modal";
import adminApi from "@admin/lib/api";
import type { ModelMetadata } from "@admin/types";
import { withAdminApp } from "../../../.storybook/decorators/admin";
import { viewport } from "../../../.storybook/viewports";

const NOW = "2026-12-06T10:00:00.000Z";

const BASE: ModelMetadata = {
  id: "m-kontext",
  providerSlug: "siliconflow",
  modelId: "black-forest-labs/FLUX.1-Kontext-max",
  displayName: "FLUX Kontext Max",
  taskType: "image-generation",
  tier: "PRO",
  contextLength: null,
  maxOutputTokens: null,
  supportsStreaming: false,
  supportsVision: true,
  supportsImageToImage: null,
  supportsInpainting: null,
  promptPricePer1k: null,
  completionPricePer1k: null,
  imagePricePerGen: 0.08,
  creditCost: 15,
  profitMargin: 2,
  isActive: true,
  isCustom: false,
  description: "Edits an image following your instructions.",
  tags: ["image-editing"],
  integratedAt: NOW,
  createdAt: NOW,
  updatedAt: NOW,
};

const FLUX2_FORCED_EDIT: ModelMetadata = {
  ...BASE,
  id: "m-flux2",
  modelId: "black-forest-labs/FLUX.2-pro",
  displayName: "FLUX 2 Pro",
  supportsVision: false,
  supportsImageToImage: true,
  description: "Admin enabled reference images for this model.",
  tags: ["high-quality"],
  imagePricePerGen: 0.05,
  creditCost: 12,
};

const CHAT_MODEL: ModelMetadata = {
  ...BASE,
  id: "m-chat",
  providerSlug: "openrouter",
  modelId: "anthropic/claude-3.5-sonnet",
  displayName: "Claude 3.5 Sonnet",
  taskType: "text-generation",
  contextLength: 200000,
  maxOutputTokens: 8192,
  supportsStreaming: true,
  promptPricePer1k: 0.003,
  completionPricePer1k: 0.015,
  imagePricePerGen: null,
  creditCost: 8,
  tags: ["high-quality"],
  description: "Anthropic's most capable model.",
};

/**
 * The admin API client is axios (XHR in the browser); route it through
 * `fetch` so the Storybook API mock (`parameters.api`) answers it.
 */
function routeAdminApiThroughFetch() {
  const previous = adminApi.defaults.adapter;
  adminApi.defaults.adapter = "fetch";
  return () => {
    adminApi.defaults.adapter = previous;
  };
}

const meta = {
  title: "Admin/Models/ModelDetailModal",
  component: ModelDetailModal,
  decorators: [withAdminApp],
  beforeEach: routeAdminApiThroughFetch,
  parameters: {
    layout: "fullscreen",
    api: { "/admin/models/m-kontext": BASE },
    docs: {
      description: {
        component:
          "Admin → AI Models → model detail: activation, tier, task type, credit cost and margin, pricing and capabilities. " +
          "For image models it exposes the **image-to-image / editing** and **inpainting** capabilities as Auto · Yes · No: Auto uses what the platform detects for the provider and model (shown in brackets); Yes/No override it (`ModelMetadata.supportsImageToImage` / `supportsInpainting`, `null` = Auto). " +
          "The web model picker and the thumbnail generator read the effective value.",
      },
      story: { inline: false, iframeHeight: 900 },
    },
  },
  argTypes: {
    open: { description: "Dialog visibility.", control: "boolean" },
    modelId: {
      description: "Id of the model to load (`GET /admin/models/:id`).",
      control: "text",
    },
    onClose: {
      description: "Cancel, Escape or after saving.",
      table: { category: "Events" },
    },
    onSaved: {
      description: "The configuration was saved.",
      table: { category: "Events" },
    },
  },
  args: {
    open: true,
    modelId: BASE.id,
    onClose: fn(),
    onSaved: fn(),
  },
} satisfies Meta<typeof ModelDetailModal>;

export default meta;
type Story = StoryObj<typeof meta>;

/** An editing model detected automatically (Auto → Yes). */
export const ImageModelAutoDetected: Story = {
  play: async () => {
    const select = await screen.findByLabelText(/image-to-image/i);
    await expect(select).toHaveValue("auto");
  },
};

/** FLUX 2 Pro forced to accept source images by an admin. */
export const ImageModelOverridden: Story = {
  args: { modelId: FLUX2_FORCED_EDIT.id },
  parameters: { api: { "/admin/models/m-flux2": FLUX2_FORCED_EDIT } },
};

/** Saving sends the override (`null` for Auto). */
export const SaveOverride: Story = {
  play: async ({ args }) => {
    const select = await screen.findByLabelText(/image-to-image/i);
    await userEvent.selectOptions(select, "no");
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(args.onSaved).toHaveBeenCalled());
  },
};

/** Text models don't show the image capability overrides. */
export const TextModel: Story = {
  args: { modelId: CHAT_MODEL.id },
  parameters: { api: { "/admin/models/m-chat": CHAT_MODEL } },
};

export const Mobile: Story = { globals: viewport("mobile") };
