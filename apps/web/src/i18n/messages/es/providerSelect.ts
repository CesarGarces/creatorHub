import type { Messages } from "../../translate";

export const providerSelect: Messages["providerSelect"] = {
  defaultLabel: "Modelo de IA",
  loading: "Cargando modelos...",
  empty: "No hay modelos disponibles para esta herramienta.",
  selectModel: "Selecciona un modelo",
  pro: "PRO",
  upgrade: "(mejora tu plan)",
  creditsShort: "{count} cr",
  manageModels: "Gestionar mis modelos",
  fallbackHint:
    "Ninguno de tus modelos elegidos sirve aquí, así que se muestran todos.",
  editModels: "Editar mis modelos",
  bestFor: "Ideal para {uses}",
  uses: {
    vision: "leer imágenes",
    multilingual: "traducciones",
    quality: "resultados de alta calidad",
    fast: "resultados rápidos",
    longContext: "documentos largos",
    imageEditing: "editar imágenes",
    imageToVideo: "animar una imagen",
    textToVideo: "videos a partir de texto",
    longForm: "clips más largos",
    budget: "uso frecuente con poco presupuesto",
    generalText: "el chat del día a día",
    generalImage: "imágenes del día a día",
    generalVideo: "videos del día a día",
  },
  badges: {
    lowestCost: "Menor costo",
    topQuality: "Máxima calidad",
  },
  menuTip:
    "Consejo: usa un modelo de Máxima calidad para el contenido final y uno de Menor costo para borradores y pruebas.",
  favorites: "Favoritos",
  otherModels: "Otros modelos",
  taskTypes: {
    "image-generation": "Imagen",
    "text-generation": "Texto",
    "video-generation": "Video",
  },
};
