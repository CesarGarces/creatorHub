import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, userEvent, within } from "storybook/test";
import type {
  ModelFavorites,
  ModelSelections,
} from "@creator-hub/shared-types";
import { ModelPreferencesCard } from "@/components/settings/model-preferences-card";
import { useModelPreferencesStore } from "@/store/model-preferences.store";
import {
  STORY_USER,
  seedWebSession,
  withWebApp,
} from "../../../.storybook/decorators/web";
import { viewport } from "../../../.storybook/viewports";

const model = (
  modelId: string,
  displayName: string,
  taskType: string,
  creditCost: number,
  tier: "free" | "pro" = "free",
  tags: string[] = [],
  supportsVision = false,
) => ({
  id: `m-${modelId}`,
  providerSlug: "openrouter",
  modelId,
  displayName,
  taskType,
  tier,
  creditCost,
  isActive: true,
  supportsStreaming: taskType === "text-generation",
  supportsVision,
  description: null,
  tags,
});

const CATALOG = [
  model(
    "deepseek-ai/DeepSeek-V4-Flash",
    "DeepSeek V4 Flash",
    "text-generation",
    1,
    "free",
    ["fast", "cheap"],
  ),
  model(
    "google/gemini-2.5-flash",
    "Gemini 2.5 Flash",
    "text-generation",
    4,
    "free",
    ["fast", "long-context"],
    true,
  ),
  model(
    "anthropic/claude-sonnet-4.5",
    "Claude Sonnet 4.5",
    "text-generation",
    12,
    "pro",
    ["high-quality", "long-context"],
  ),
  model(
    "black-forest-labs/FLUX.2-pro",
    "FLUX.2 Pro",
    "image-generation",
    8,
    "pro",
    ["high-quality"],
  ),
  model(
    "Tongyi-MAI/Z-Image-Turbo",
    "Z-Image Turbo",
    "image-generation",
    2,
    "free",
    ["fast", "cheap"],
  ),
  model(
    "bytedance/seedance-1-pro",
    "Seedance 1 Pro",
    "video-generation",
    60,
    "pro",
    ["video", "high-quality", "long-form"],
    true,
  ),
  model("kwaivgi/kling-v2.1", "Kling 2.1", "video-generation", 45, "pro", [
    "video",
    "text-to-video",
  ]),
];

const ALL: ModelSelections = { text: null, image: null, video: null };
const CUSTOM: ModelSelections = {
  text: ["deepseek-ai/DeepSeek-V4-Flash", "google/gemini-2.5-flash"],
  image: null,
  video: ["kwaivgi/kling-v2.1"],
};

const NO_FAVORITES: ModelFavorites = { text: [], image: [], video: [] };
const FAVORITES: ModelFavorites = {
  text: ["google/gemini-2.5-flash"],
  image: [],
  video: ["kwaivgi/kling-v2.1"],
};

const modelsApi = (
  selections: ModelSelections,
  favorites: ModelFavorites = NO_FAVORITES,
) => ({
  "/ai/models": CATALOG,
  "GET /user/model-preferences": { selections, favorites, updatedAt: null },
});

/** Seeds the store as if the user's preferences had loaded. */
function seedSelections(
  selections: ModelSelections,
  favorites: ModelFavorites = NO_FAVORITES,
): void {
  useModelPreferencesStore.setState({
    selections,
    favorites,
    saved: selections,
    savedFavorites: favorites,
    isHydrated: true,
    ownerId: STORY_USER.id,
  });
}

const meta = {
  title: "Web/Settings/ModelPreferencesCard",
  component: ModelPreferencesCard,
  decorators: [
    (Story) => (
      <div className="mx-auto max-w-3xl">
        <Story />
      </div>
    ),
    withWebApp,
  ],
  beforeEach: () => {
    seedWebSession();
    seedSelections(ALL);
  },
  parameters: {
    layout: "padded",
    api: modelsApi(ALL),
    docs: {
      description: {
        component:
          'Settings → AI models (`#models`): the active models grouped by type — text, image, video — each with an on/off toggle. The models switched on are the ones the tools\' model menu (`ProviderSelect`) lists. Every model is on until the user customizes a type; switching them all on again goes back to "all models", so new models show up by themselves. Each model says what it is best for (from its tags and capabilities), and **Lowest cost** / **Top quality** badges mark the models that stand out in their type. The ★ button makes a model a favorite: favorites go first in the model menu (a tool with no model chosen starts with the first one); starring a model that is off switches it on. Each type keeps at least one model. Changes save at once; **Show all models** resets every type.',
      },
    },
  },
} satisfies Meta<typeof ModelPreferencesCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  globals: viewport("desktop"),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const claude = await canvas.findByRole("switch", {
      name: /Claude Sonnet 4\.5/,
    });

    await expect(claude).toHaveAttribute("aria-checked", "true");
    await userEvent.click(claude);
    await expect(claude).toHaveAttribute("aria-checked", "false");
    await expect(await canvas.findByText("2 of 3 shown")).toBeVisible();

    await userEvent.click(claude);
    await expect(claude).toHaveAttribute("aria-checked", "true");

    const star = canvas.getByRole("button", {
      name: "Favorite: Claude Sonnet 4.5",
    });
    await expect(star).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(star);
    await expect(star).toHaveAttribute("aria-pressed", "true");
  },
};

export const Customized: Story = {
  beforeEach: () => seedSelections(CUSTOM, FAVORITES),
  parameters: { api: modelsApi(CUSTOM, FAVORITES) },
  globals: viewport("desktop"),
};

export const Phone: Story = {
  beforeEach: () => seedSelections(CUSTOM, FAVORITES),
  parameters: { api: modelsApi(CUSTOM, FAVORITES) },
  globals: viewport("mobile"),
};
