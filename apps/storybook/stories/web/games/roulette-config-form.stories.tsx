import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";
import { RouletteConfigForm } from "@/components/games/roulette-config-form";
import { withWebApp } from "../../../.storybook/decorators/web";

const meta = {
  title: "Web/Games/RouletteConfigForm",
  component: RouletteConfigForm,
  decorators: [withWebApp],
  parameters: {
    layout: "centered",
    docs: {
      description: {
        component:
          "Creator-side configuration of a live roulette: colors or text " +
          "mode, slots (add one, add many, remove), spin duration and a live " +
          "preview of the wheel.",
      },
    },
  },
  args: {
    onSubmit: fn(async () => undefined),
  },
} satisfies Meta<typeof RouletteConfigForm>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The form as the creator sees it before creating a room. */
export const Default: Story = {
  render: (args) => (
    <div className="w-full max-w-2xl rounded-2xl border border-border bg-surface p-5">
      <RouletteConfigForm {...args} />
    </div>
  ),
};
