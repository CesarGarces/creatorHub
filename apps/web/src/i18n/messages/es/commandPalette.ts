import type { Messages } from "../../translate";

export const commandPalette: Messages["commandPalette"] = {
  label: "Paleta de comandos",
  placeholder: "Busca herramientas, agentes, páginas...",
  empty: "No se encontraron resultados.",
  groups: {
    tools: "Herramientas",
    agents: "Agentes",
    navigation: "Navegación",
    account: "Cuenta",
    other: "Otros",
  },
  items: {
    thumbnail: {
      label: "Generador de miniaturas",
      description: "Crea miniaturas impactantes",
    },
    xPostAgent: {
      label: "Agente de publicación en X",
      description: "Publica tweets en X",
    },
    xResearchAgent: {
      label: "Agente de investigación en X",
      description: "Busca tendencias en X",
    },
    planner: {
      label: "Planificador de contenido",
      description: "Programa la producción de tus videos",
    },
    clipper: {
      label: "Recortador de video",
      description: "Encuentra momentos destacados y exporta clips",
    },
    robotina: {
      label: "Robotina",
      description: "Habla con tu asistente de voz con IA",
    },
    dashboard: { label: "Panel", description: "Ir al panel" },
    tools: {
      label: "Todas las herramientas",
      description: "Explora todas las herramientas",
    },
    agents: {
      label: "Todos los agentes",
      description: "Explora todos los agentes",
    },
    credits: { label: "Créditos", description: "Gestiona tus créditos" },
    history: {
      label: "Historial",
      description: "Consulta el historial de generaciones",
    },
    settings: {
      label: "Configuración",
      description: "Configuración de la aplicación",
    },
    support: { label: "Soporte", description: "Chatea con nuestro equipo" },
  },
};
