import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";
import type {
  SupportCategory,
  SupportTicketDetail,
} from "@creator-hub/shared-types";
import { SupportChat } from "@/components/support/support-chat";
import { useSupportStore } from "@/store/support.store";
import { seedWebSession, withWebApp } from "../../../.storybook/decorators/web";
import { viewport } from "../../../.storybook/viewports";

const T0 = "2026-12-04T10:00:00.000Z";

const TICKET: SupportTicketDetail = {
  id: "t1",
  number: 42,
  supportId: "SUP-0042",
  category: "PAYMENTS_CREDITS",
  status: "IN_PROGRESS",
  createdAt: T0,
  updatedAt: T0,
  lastMessageAt: T0,
  closedAt: null,
  messageCount: 3,
  lastMessage: {
    senderRole: "ADMIN",
    preview: "We are reviewing the duplicate charge.",
    createdAt: T0,
  },
  awaitingReply: false,
  messages: [
    {
      id: "m1",
      ticketId: "t1",
      senderRole: "USER",
      senderName: null,
      content: "I was charged twice for the same plan.",
      createdAt: T0,
    },
    {
      id: "m2",
      ticketId: "t1",
      senderRole: "ADMIN",
      senderName: "Support",
      content:
        "Thanks for reporting it, Ana. We are reviewing the duplicate charge and will refund it shortly.",
      createdAt: T0,
    },
  ],
};

interface ChatState {
  activeTicket?: SupportTicketDetail | null;
  draftCategory?: SupportCategory | null;
}

function seedChat({ activeTicket = null, draftCategory = null }: ChatState) {
  useSupportStore.setState({
    tickets: [],
    isLoadingTickets: false,
    hasLoadedTickets: true,
    activeTicketId: activeTicket?.id ?? null,
    activeTicket,
    isLoadingTicket: false,
    draftCategory,
    isSending: false,
    error: null,
  });
}

const meta = {
  title: "Web/Support/SupportChat",
  component: SupportChat,
  decorators: [
    (Story) => (
      <div className="mx-auto h-[560px] w-full max-w-md overflow-hidden rounded-xl border border-border bg-surface">
        <Story />
      </div>
    ),
    withWebApp,
  ],
  beforeEach: () => {
    seedWebSession();
    seedChat({});
  },
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          'The support chat: "How can we help you?" with the three categories, then the conversation with the support team (live over Socket.IO).',
      },
    },
  },
  argTypes: {
    onBack: {
      description:
        "Phones: returns to the list of requests (hidden on desktop).",
      control: false,
    },
  },
  args: { onBack: fn() },
} satisfies Meta<typeof SupportChat>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NewRequest: Story = {};

export const CategoryPicked: Story = {
  beforeEach: () => seedChat({ draftCategory: "PAYMENTS_CREDITS" }),
};

export const Conversation: Story = {
  beforeEach: () => seedChat({ activeTicket: TICKET }),
  globals: viewport("mobile"),
};

export const ClosedConversation: Story = {
  beforeEach: () =>
    seedChat({
      activeTicket: { ...TICKET, status: "CLOSED", closedAt: T0 },
    }),
};
