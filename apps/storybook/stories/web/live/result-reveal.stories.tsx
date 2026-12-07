import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";
import { ResultReveal } from "@/components/live/result-reveal";
import { withWebApp } from "../../../.storybook/decorators/web";
import { ROULETTE_RESULT } from "../../fixtures/live";

const meta = {
  title: "Web/Live/ResultReveal",
  component: ResultReveal,
  decorators: [withWebApp],
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "The finish when the wheel stops: flash, light rays in the winning " +
          "color, the winning slot slamming in and a confetti burst, then it " +
          "steps aside for the result card. Tap or Esc skips it.",
      },
    },
  },
  args: {
    result: ROULETTE_RESULT,
    mode: "text",
    spinNumber: 3,
    variant: "fullscreen",
    onDone: fn(),
  },
} satisfies Meta<typeof ResultReveal>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The full-screen reveal seen by viewers. */
export const Fullscreen: Story = {};

/** The contained reveal used inside the host panel. */
export const Contained: Story = {
  args: { variant: "contained" },
  render: (args) => (
    <div className="relative min-h-96 w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-surface">
      <ResultReveal {...args} />
    </div>
  ),
};
