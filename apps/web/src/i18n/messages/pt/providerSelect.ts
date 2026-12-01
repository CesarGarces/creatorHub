import type { Messages } from "../../translate";

export const providerSelect: Messages["providerSelect"] = {
  defaultLabel: "Modelo de IA",
  loading: "Carregando modelos...",
  empty: "Nenhum modelo disponível para esta ferramenta.",
  selectModel: "Selecione um modelo",
  pro: "PRO",
  upgrade: "(faça upgrade)",
  creditsShort: "{count} cr",
  manageModels: "Gerenciar meus modelos",
  fallbackHint:
    "Nenhum dos seus modelos escolhidos funciona aqui, então todos são exibidos.",
  editModels: "Editar meus modelos",
  bestFor: "Ideal para {uses}",
  uses: {
    vision: "ler imagens",
    multilingual: "traduções",
    quality: "resultados de alta qualidade",
    fast: "resultados rápidos",
    longContext: "documentos longos",
    imageEditing: "editar imagens",
    imageToVideo: "animar uma imagem",
    textToVideo: "vídeos a partir de texto",
    longForm: "clipes mais longos",
    budget: "uso frequente com pouco orçamento",
    generalText: "o chat do dia a dia",
    generalImage: "imagens do dia a dia",
    generalVideo: "vídeos do dia a dia",
  },
  badges: {
    lowestCost: "Menor custo",
    topQuality: "Máxima qualidade",
  },
  menuTip:
    "Dica: use um modelo de Máxima qualidade para o conteúdo final e um de Menor custo para rascunhos e testes.",
  favorites: "Favoritos",
  otherModels: "Outros modelos",
  taskTypes: {
    "image-generation": "Imagem",
    "text-generation": "Texto",
    "video-generation": "Vídeo",
  },
};
