import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";
import { UserSummaryModal } from "@admin/components/support/user-summary-modal";
import type { User } from "../../../../admin/src/types";
import { withAdminApp } from "../../../.storybook/decorators/admin";

const USER: User = {
  id: "u1",
  email: "cesar.garces@test.com",
  name: "Cesar Garces",
  role: "USER",
  plan: "PREMIUM",
  currentCredits: 1250,
  purchasedCredits: 3000,
  totalCredits: 4250,
  isActive: true,
  createdAt: "2026-01-15T09:30:00.000Z",
  lastLoginAt: "2026-12-01T12:28:00.000Z",
};

const meta = {
  title: "Admin/Support/UserSummaryModal",
  component: UserSummaryModal,
  decorators: [withAdminApp],
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "Opened from a support request (View user): name, email, plan and current/purchased credits without leaving the chat.",
      },
    },
  },
  argTypes: {
    open: {
      description: "Whether the dialog is visible.",
      control: "boolean",
    },
    onClose: {
      description: "Closes the dialog.",
      control: false,
    },
    userId: {
      description:
        "User whose account is shown; loaded with GET /admin/users/:id.",
      control: "text",
    },
    fallbackName: {
      description: "Name shown while the user loads (from the ticket).",
      control: "text",
    },
    fallbackEmail: {
      description: "Email shown while the user loads (from the ticket).",
      control: "text",
    },
    initialUser: {
      description: "Already-known user, used instead of the loading state.",
      control: false,
    },
  },
  args: {
    open: true,
    onClose: fn(),
    userId: USER.id,
    fallbackName: USER.name,
    fallbackEmail: USER.email,
    initialUser: USER,
  },
} satisfies Meta<typeof UserSummaryModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Premium: Story = {};

export const FreePlan: Story = {
  args: {
    initialUser: {
      ...USER,
      plan: "FREE",
      currentCredits: 80,
      purchasedCredits: 0,
      totalCredits: 80,
    },
  },
};
