import { formatCopy, type CopyVars } from "@/lib/thumbnail/edit-copy";

/**
 * Copy for the video generator's image-to-video flow. Looked up via
 * `tOptional("videoSource.<key>")`, so catalog entries take precedence;
 * these tables are the built-in fallback per locale.
 */
const en = {
  startingImage: "Starting image",
  startingImageOptional: "Starting image (optional)",
  startingImageHint:
    "Animate an image: the video starts from it and keeps its look.",
  orPasteUrl: "Or paste an image URL",
  useUrl: "Use",
  invalidUrl: "Enter a valid https image URL.",
  fromVariation: "Variation #{number} · Thumbnail generator",
  fromVariationGeneric: "Thumbnail variation",
  fromAsset: "Saved asset",
  fromUpload: "Uploaded image",
  fromUrl: "Image from URL",
  unsavedVariationHint:
    "This variation isn't saved yet. Save it in the thumbnail generator to keep it.",
  backToThumbnails: "Back to thumbnails",
  previewUnavailable: "Preview unavailable",
  motionLabel: "Motion (optional)",
  motionPlaceholder:
    "Describe the motion, e.g. slow zoom in, the cat rolls forward, confetti falls…",
  motionHint:
    "Leave it empty for a subtle animation. The subject and composition are kept.",
  animate: "Animate image",
  modeImageToVideo: "Image to video",
  modeTextToVideo: "Text to video",
  modelNeedsImage: "{model} needs a starting image.",
  modelNeedsImageHint: "Attach an image above or pick a text-to-video model.",
  modelCantUseImage: "{model} can't start from an image.",
  noImageModels: "None of your video models can start from an image.",
  noImageModelsLocked: "Image-to-video needs a paid-plan model.",
  addModel: "Add an image-to-video model",
  seePlans: "See plans",
  autoSwitched: "Switched to {model}, which can animate images.",
  restoredModel: "Back to {model} for text-to-video.",
  undo: "Undo",
  switchModel: "Switch model",
  sourceMissing: "This image can't be used.",
  chooseAnother: "Choose another image",
  fileInvalid: "Use a PNG, JPEG or WebP image.",
  fileTooLarge: "The image is too large (max {max} MB).",
} as const;

export type VideoCopyKey = keyof typeof en;
type CopyTable = Record<VideoCopyKey, string>;

const es: CopyTable = {
  startingImage: "Imagen inicial",
  startingImageOptional: "Imagen inicial (opcional)",
  startingImageHint:
    "Anima una imagen: el video parte de ella y conserva su aspecto.",
  orPasteUrl: "O pega la URL de una imagen",
  useUrl: "Usar",
  invalidUrl: "Introduce una URL https válida de una imagen.",
  fromVariation: "Variación #{number} · Generador de miniaturas",
  fromVariationGeneric: "Variación de miniatura",
  fromAsset: "Asset guardado",
  fromUpload: "Imagen subida",
  fromUrl: "Imagen desde URL",
  unsavedVariationHint:
    "Esta variación aún no está guardada. Guárdala en el generador de miniaturas para conservarla.",
  backToThumbnails: "Volver a miniaturas",
  previewUnavailable: "Vista previa no disponible",
  motionLabel: "Movimiento (opcional)",
  motionPlaceholder:
    "Describe el movimiento, p. ej. zoom lento, el gato avanza, cae confeti…",
  motionHint:
    "Déjalo vacío para una animación sutil. Se conservan el sujeto y la composición.",
  animate: "Animar imagen",
  modeImageToVideo: "Imagen a video",
  modeTextToVideo: "Texto a video",
  modelNeedsImage: "{model} necesita una imagen inicial.",
  modelNeedsImageHint:
    "Añade una imagen arriba o elige un modelo de texto a video.",
  modelCantUseImage: "{model} no puede partir de una imagen.",
  noImageModels: "Ninguno de tus modelos de video admite imagen a video.",
  noImageModelsLocked: "Imagen a video requiere un modelo de un plan de pago.",
  addModel: "Añade un modelo imagen a video",
  seePlans: "Ver planes",
  autoSwitched: "Cambiamos a {model}, que puede animar imágenes.",
  restoredModel: "Volvimos a {model} para texto a video.",
  undo: "Deshacer",
  switchModel: "Cambiar modelo",
  sourceMissing: "Esta imagen no se puede usar.",
  chooseAnother: "Elegir otra imagen",
  fileInvalid: "Usa una imagen PNG, JPEG o WebP.",
  fileTooLarge: "La imagen es demasiado grande (máx. {max} MB).",
};

const pt: CopyTable = {
  startingImage: "Imagem inicial",
  startingImageOptional: "Imagem inicial (opcional)",
  startingImageHint:
    "Anime uma imagem: o vídeo começa nela e mantém a aparência.",
  orPasteUrl: "Ou cole a URL de uma imagem",
  useUrl: "Usar",
  invalidUrl: "Informe uma URL https válida de imagem.",
  fromVariation: "Variação #{number} · Gerador de miniaturas",
  fromVariationGeneric: "Variação de miniatura",
  fromAsset: "Asset salvo",
  fromUpload: "Imagem enviada",
  fromUrl: "Imagem de URL",
  unsavedVariationHint:
    "Esta variação ainda não foi salva. Salve-a no gerador de miniaturas para mantê-la.",
  backToThumbnails: "Voltar às miniaturas",
  previewUnavailable: "Pré-visualização indisponível",
  motionLabel: "Movimento (opcional)",
  motionPlaceholder:
    "Descreva o movimento, ex.: zoom lento, o gato avança, cai confete…",
  motionHint:
    "Deixe vazio para uma animação sutil. O tema e a composição são mantidos.",
  animate: "Animar imagem",
  modeImageToVideo: "Imagem para vídeo",
  modeTextToVideo: "Texto para vídeo",
  modelNeedsImage: "{model} precisa de uma imagem inicial.",
  modelNeedsImageHint:
    "Adicione uma imagem acima ou escolha um modelo de texto para vídeo.",
  modelCantUseImage: "{model} não pode começar de uma imagem.",
  noImageModels: "Nenhum dos seus modelos de vídeo aceita imagem para vídeo.",
  noImageModelsLocked: "Imagem para vídeo requer um modelo de plano pago.",
  addModel: "Adicione um modelo imagem para vídeo",
  seePlans: "Ver planos",
  autoSwitched: "Mudamos para {model}, que pode animar imagens.",
  restoredModel: "Voltamos para {model} para texto para vídeo.",
  undo: "Desfazer",
  switchModel: "Trocar modelo",
  sourceMissing: "Esta imagem não pode ser usada.",
  chooseAnother: "Escolher outra imagem",
  fileInvalid: "Use uma imagem PNG, JPEG ou WebP.",
  fileTooLarge: "A imagem é grande demais (máx. {max} MB).",
};

export const VIDEO_COPY: Record<"en" | "es" | "pt", CopyTable> = { en, es, pt };

export function videoFallbackCopy(
  locale: string | undefined,
  key: VideoCopyKey,
): string {
  const lang = (locale ?? "en").slice(0, 2) as keyof typeof VIDEO_COPY;
  return (VIDEO_COPY[lang] ?? en)[key] ?? en[key];
}

export { formatCopy, type CopyVars };
