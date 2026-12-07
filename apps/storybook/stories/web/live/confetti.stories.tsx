import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Confetti } from "@/components/live/confetti";
import { WHEEL_COLORS } from "../../fixtures/live";

const meta = {
  title: "Web/Live/Confetti",
  component: Confetti,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "Canvas confetti burst with no dependency: two cannons from the " +
          "lower corners plus a center burst, gravity and air drag, fading " +
          "out at the end. Renders nothing when the user prefers reduced motion.",
      },
    },
  },
  args: {
    colors: WHEEL_COLORS,
    count: 180,
    durationMs: 3200,
  },
} satisfies Meta<typeof Confetti>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The full burst, as shown after a spin settles. */
export const Burst: Story = {
  render: (args) => (
    <div className="relative h-dvh w-full overflow-hidden bg-bg">
      <Confetti {...args} />
    </div>
  ),
};

/** A shorter, smaller burst for contained panels. */
export const Subtle: Story = {
  args: { count: 60, durationMs: 1600 },
  render: (args) => (
    <div className="relative h-80 w-full overflow-hidden rounded-2xl border border-border bg-surface">
      <Confetti {...args} />
    </div>
  ),
};
