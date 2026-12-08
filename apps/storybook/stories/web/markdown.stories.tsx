import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Markdown } from "@/components/markdown";
import { withWebApp } from "../../.storybook/decorators/web";

const meta = {
  title: "Web/Markdown",
  component: Markdown,
  decorators: [
    withWebApp,
    (Story) => (
      <div className="w-full max-w-2xl rounded-xl border border-border bg-surface p-4 text-text">
        <Story />
      </div>
    ),
  ],
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Renders model output as GitHub-flavoured Markdown (headings, lists, tables, code, links). Raw HTML is escaped, so untrusted model text stays safe.",
      },
    },
  },
  argTypes: {
    content: {
      description: "Markdown text produced by the model.",
      control: "text",
    },
    className: {
      description: "Extra classes on the wrapper (e.g. text size).",
      control: "text",
    },
  },
  args: {
    content: "Hola **creador** 👋 ¿en qué te puedo ayudar?",
  },
} satisfies Meta<typeof Markdown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Headings, bold and lists, like a generated script or outline. */
export const Script: Story = {
  args: {
    content: [
      "## 🎬 HOOK (0:00 - 0:15)",
      "",
      "**Opción 1:** [Pantalla negra] Un contador sube hasta congelarse en ***3,5 HORAS***.",
      "",
      "**Opción 2:** Un gráfico de barras explota.",
      "",
      "---",
      "",
      "## 🔥 DEVELOPMENT (0:15 - 4:15)",
      "",
      "### Introducción (0:15 - 0:50)",
      "",
      "- Plantea el problema",
      "- Muestra el coste real",
      "- Abre la promesa del vídeo",
    ].join("\n"),
  },
};

/** Inline code, fenced code blocks and links. */
export const CodeAndLinks: Story = {
  args: {
    content: [
      "Usa `const x = 1` para declarar la variable.",
      "",
      "```ts",
      "export function greet(name: string) {",
      "  return `Hola, ${name}`;",
      "}",
      "```",
      "",
      "Más info en [la documentación](https://example.com).",
    ].join("\n"),
  },
};

/** GitHub tables and blockquotes. */
export const Table: Story = {
  args: {
    content: [
      "| Plataforma | Duración | Formato |",
      "| --- | --- | --- |",
      "| YouTube | 10-15 min | Long |",
      "| TikTok | 30-60 s | Short |",
      "",
      "> Consejo: sube siempre con miniatura propia.",
    ].join("\n"),
  },
};
