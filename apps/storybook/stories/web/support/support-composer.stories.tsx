import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";
import { SupportComposer } from "@/components/support/support-composer";
import { withWebApp } from "../../../.storybook/decorators/web";

const meta = {
  title: "Web/Support/SupportComposer",
  component: SupportComposer,
  decorators: [
    (Story) => (
      <div className="w-full max-w-xl rounded-xl border border-border bg-surface">
        <Story />
      </div>
    ),
    withWebApp,
  ],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Message box of the support chat: Enter sends, Shift+Enter adds a line. Shows the characters left near the limit and keeps the text when sending fails.",
      },
    },
  },
  argTypes: {
    placeholder: {
      description: "Placeholder of the textarea.",
      control: "text",
    },
    disabled: {
      description:
        "Blocks typing and sending (e.g. before picking a category).",
      control: "boolean",
    },
    isSending: {
      description: "Disables the box while the message is in flight.",
      control: "boolean",
    },
    onSend: {
      description:
        "Sends the text; resolves `true` to clear it, `false` to keep it.",
      control: false,
    },
  },
  args: {
    placeholder: "Write your message…",
    disabled: false,
    isSending: false,
    onSend: fn(async () => true),
  },
} satisfies Meta<typeof SupportComposer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Sending: Story = { args: { isSending: true } };

export const Disabled: Story = { args: { disabled: true } };
