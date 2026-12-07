import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { LiveGuestView } from "@/components/live/guest-view";
import { withWebApp } from "../../../.storybook/decorators/web";

const meta = {
  title: "Web/Live/GuestView",
  component: LiveGuestView,
  decorators: [withWebApp],
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "Public, full-screen view of a live roulette: invite + name, the " +
          "waiting lobby, the spin and the result. It joins the `/live` " +
          "namespace with the join token from the link, so the story shows " +
          "the connecting state without a running API.",
      },
    },
  },
  args: {
    roomId: "story-room",
  },
} satisfies Meta<typeof LiveGuestView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** What an anonymous viewer sees after opening a share link. */
export const Default: Story = {};
