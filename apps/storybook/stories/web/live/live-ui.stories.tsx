import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";
import {
  HostAvatar,
  JoinTicker,
  LiveBadge,
  ResultCard,
  SoundToggle,
  ViewerCount,
} from "@/components/live/live-ui";
import { withWebApp } from "../../../.storybook/decorators/web";
import { ROULETTE_RESULT } from "../../fixtures/live";

const meta = {
  title: "Web/Live/LiveUi",
  component: LiveBadge,
  decorators: [withWebApp],
  parameters: {
    layout: "centered",
    docs: {
      description: {
        component:
          "Small pieces shared by the host panel, the OBS overlay and the " +
          "guest view: the LIVE pill, viewer count, host avatar, join ticker, " +
          "the winning-slot card and the sound toggle.",
      },
    },
  },
  args: {
    label: "LIVE",
  },
} satisfies Meta<typeof LiveBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Pulsing red pill shown while a room is live. */
export const Badge: Story = {};

/** How many people are watching. */
export const Viewers: Story = {
  render: () => <ViewerCount count={128} />,
};

/** Host identity, with and without an avatar. */
export const Avatar: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <HostAvatar name="Ana Creator" avatarUrl={null} online />
      <HostAvatar
        name="Luis"
        avatarUrl="https://i.pravatar.cc/80?img=12"
        size="lg"
      />
    </div>
  ),
};

/** One line per presence batch: who just joined. */
export const Ticker: Story = {
  render: () => (
    <JoinTicker joins={{ names: ["Luis", "Marta"], overflow: 12, at: 1 }} />
  ),
};

/** The winning slot, big. Colors mode shows the swatch as the answer. */
export const Result: Story = {
  render: () => (
    <ResultCard result={ROULETTE_RESULT} spinNumber={3} mode="text" />
  ),
};

/** Sound on/off, including the state that still needs a tap to unlock. */
export const Sound: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <SoundToggle muted={false} unlocked onToggle={fn()} onUnlock={fn()} />
      <SoundToggle muted unlocked={false} onToggle={fn()} onUnlock={fn()} />
    </div>
  ),
};
