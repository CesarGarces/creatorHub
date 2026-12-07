import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";
import { RouletteWheel } from "@/components/live/roulette-wheel";
import { ROULETTE_CONFIG } from "../../fixtures/live";

const meta = {
  title: "Web/Live/RouletteWheel",
  component: RouletteWheel,
  parameters: {
    layout: "centered",
    docs: {
      description: {
        component:
          "The live roulette. Every screen renders the same wheel from the " +
          "same config, and during a spin the same angle for the same server " +
          "time. Rendering is written straight to the DOM each frame.",
      },
    },
  },
  args: {
    config: ROULETTE_CONFIG,
    rotation: 0,
    spin: null,
    highlightIndex: null,
    idle: false,
    celebrate: false,
    onTick: fn(),
  },
  render: (args) => (
    <div className="aspect-square w-full max-w-md rounded-3xl border border-border bg-surface p-6">
      <RouletteWheel {...args} />
    </div>
  ),
} satisfies Meta<typeof RouletteWheel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Slow decorative rotation (lobby / invite screen). */
export const Idle: Story = { args: { idle: true } };

/** At rest, with the winning segment highlighted. */
export const WinnerHighlighted: Story = {
  args: { highlightIndex: 2 },
};

/** Impact, shockwave and lights after the wheel stops. */
export const Celebrate: Story = {
  args: { highlightIndex: 2, celebrate: true },
};
