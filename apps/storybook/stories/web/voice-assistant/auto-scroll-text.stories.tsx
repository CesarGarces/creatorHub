import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";
import { AutoScrollText } from "@/components/voice-assistant/auto-scroll-text";
import { withWebApp } from "../../../.storybook/decorators/web";

const LONG_TEXT =
  '¡Perfecto, los estoy creando ahora! Primero el de la noche del 24. ¡Listo! El evento "Felicies fiestas" quedó creado para el jueves 24 de diciembre de 20:00 a 21:00. También te agregué un recordatorio 15 minutos antes. ¿Quieres que agregue el ensayo del día anterior?';

const meta = {
  title: "Web/Voice assistant/AutoScrollText",
  component: AutoScrollText,
  decorators: [
    (Story) => (
      <div className="w-[26rem] max-w-full">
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
          "Robotina's caption text (dashboard widget). When the text fits in the fixed two-line area it sits still, centered. When it overflows, it scrolls down smoothly, pauses at the end, returns to the top and repeats — pausing on hover, touch and focus so it can also be scrolled by hand. Respects `prefers-reduced-motion`.",
      },
    },
  },
  argTypes: {
    text: {
      description: "The caption to show (reply, live transcript or hint).",
    },
    className: {
      description: "Sizing and typography classes (the widget uses `h-10`).",
      control: "text",
    },
  },
  args: {
    text: "¡Hola! ¿En qué puedo ayudarte hoy?",
    className:
      "h-10 w-full max-w-sm text-center text-xs leading-5 text-text-muted",
  },
} satisfies Meta<typeof AutoScrollText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Short: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText("¡Hola! ¿En qué puedo ayudarte hoy?"),
    ).toBeVisible();
  },
};

export const LongScrolls: Story = {
  args: { text: LONG_TEXT },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(LONG_TEXT.slice(0, 30), {
        exact: false,
      }),
    ).toBeVisible();
  },
};
