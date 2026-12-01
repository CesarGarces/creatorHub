import type { Messages } from "../../translate";

export const commandPalette: Messages["commandPalette"] = {
  label: "Paleta de comandos",
  placeholder: "Pesquise ferramentas, agentes, páginas...",
  empty: "Nenhum resultado encontrado.",
  groups: {
    tools: "Ferramentas",
    agents: "Agentes",
    navigation: "Navegação",
    account: "Conta",
    other: "Outros",
  },
  items: {
    thumbnail: {
      label: "Gerador de thumbnails",
      description: "Crie thumbnails incríveis",
    },
    xPostAgent: {
      label: "Agente de publicação no X",
      description: "Publique tweets no X",
    },
    xResearchAgent: {
      label: "Agente de pesquisa no X",
      description: "Pesquise tendências no X",
    },
    planner: {
      label: "Planejador de conteúdo",
      description: "Agende a produção dos seus vídeos",
    },
    clipper: {
      label: "Cortador de vídeo",
      description: "Encontre destaques e exporte clipes",
    },
    robotina: {
      label: "Robotina",
      description: "Converse com sua assistente de voz com IA",
    },
    dashboard: { label: "Painel", description: "Ir para o painel" },
    tools: {
      label: "Todas as ferramentas",
      description: "Explore todas as ferramentas",
    },
    agents: {
      label: "Todos os agentes",
      description: "Explore todos os agentes",
    },
    credits: { label: "Créditos", description: "Gerencie seus créditos" },
    history: {
      label: "Histórico",
      description: "Veja o histórico de gerações",
    },
    settings: {
      label: "Configurações",
      description: "Configurações do aplicativo",
    },
    support: { label: "Suporte", description: "Converse com a nossa equipe" },
  },
};
