import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";
import type { SupportTicketSummary } from "@creator-hub/shared-types";
import { SupportTicketList } from "@/components/support/support-ticket-list";
import { useSupportStore } from "@/store/support.store";
import { seedWebSession, withWebApp } from "../../../.storybook/decorators/web";

const T0 = "2026-12-04T10:00:00.000Z";

const TICKETS: SupportTicketSummary[] = [
  {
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
  },
  {
    id: "t2",
    number: 41,
    supportId: "SUP-0041",
    category: "TECHNICAL_ISSUE",
    status: "OPEN",
    createdAt: T0,
    updatedAt: T0,
    lastMessageAt: T0,
    closedAt: null,
    messageCount: 1,
    lastMessage: {
      senderRole: "USER",
      preview: "The thumbnail generator keeps failing.",
      createdAt: T0,
    },
    awaitingReply: true,
  },
  {
    id: "t3",
    number: 40,
    supportId: "SUP-0040",
    category: "PLATFORM_USAGE",
    status: "CLOSED",
    createdAt: T0,
    updatedAt: T0,
    lastMessageAt: T0,
    closedAt: T0,
    messageCount: 5,
    lastMessage: {
      senderRole: "ADMIN",
      preview: "Glad it worked. Closing this request.",
      createdAt: T0,
    },
    awaitingReply: false,
  },
];

function seedTickets(tickets: SupportTicketSummary[]) {
  useSupportStore.setState({
    tickets,
    isLoadingTickets: false,
    hasLoadedTickets: true,
    activeTicketId: null,
    activeTicket: null,
    isLoadingTicket: false,
    draftCategory: null,
    isSending: false,
    error: null,
  });
}

const meta = {
  title: "Web/Support/SupportTicketList",
  component: SupportTicketList,
  decorators: [
    (Story) => (
      <div className="mx-auto h-[440px] w-full max-w-md overflow-hidden rounded-xl border border-border bg-surface">
        <Story />
      </div>
    ),
    withWebApp,
  ],
  beforeEach: () => {
    seedWebSession();
    seedTickets(TICKETS);
  },
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "The user's support requests, most recent conversation first. Each row shows the support ID, status, category, last message and when it arrived; the open request is highlighted.",
      },
    },
  },
  argTypes: {
    onNewRequest: {
      description: "Starts a new request (category picker).",
      control: false,
    },
    onOpen: {
      description: "Opens the conversation of a request given its id.",
      control: false,
    },
  },
  args: {
    onNewRequest: fn(),
    onOpen: fn(),
  },
} satisfies Meta<typeof SupportTicketList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
  beforeEach: () => seedTickets([]),
};
