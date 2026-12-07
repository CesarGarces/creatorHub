import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { HostControlPanel } from "@/components/games/host-control-panel";
import { withWebApp } from "../../../.storybook/decorators/web";

const meta = {
  title: "Web/Games/HostControlPanel",
  component: HostControlPanel,
  decorators: [withWebApp],
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "Host view of a live roulette: the synchronized wheel, the only " +
          "Spin button, the share link (copy / replace), the audience count " +
          "and End. It joins the `/live` namespace for the given room, so the " +
          "story shows the connecting state without a running API.",
      },
    },
  },
  args: {
    roomId: "story-room",
  },
} satisfies Meta<typeof HostControlPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The panel a creator keeps open while streaming. */
export const Default: Story = {};
