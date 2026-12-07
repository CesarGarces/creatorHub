/**
 * Copy for image-to-image editing and the variation history.
 *
 * Looked up via `tOptional("thumbnailEdit.<key>")`, so entries added to the
 * i18n message catalogs take precedence. These tables are the built-in
 * fallback for each locale. Placeholders use `{name}`.
 */
const en = {
  sourceTitle: "Source image",
  sourceHint:
    "Upload an image or pick a variation to edit it with your prompt.",
  editingVariation: "Editing variation #{number}",
  usingReference: "Using your reference image",
  usingReferenceUrl: "Using an image from a URL",
  instructionHint:
    "The model applies your prompt to this image and keeps its composition.",
  img2imgHint: "Your prompt is applied on top of this image.",
  removeSource: "Remove source",
  editThisImage: "Edit this image",
  applyEdit: "Apply edit",
  editPromptPlaceholder:
    "Describe the change, e.g. make the background red, add a surprised face…",
  orUseUrl: "Or paste an image URL",
  useUrl: "Use",
  invalidUrl: "Enter a valid https image URL.",
  fileTooLarge: "The image is too large (max {max} MB).",
  fileInvalid: "Use a PNG, JPEG or WebP image.",
  pickVariationHint: "Tip: select a variation to keep editing it.",
  strength: "Change strength",
  strengthHint: "Low keeps more of the original; high changes more.",
  modelIncompatible: "{model} can't edit images.",
  autoSwitched: "Switched to {model}, which can edit images.",
  restoredModel: "Back to {model} for text-to-image.",
  undo: "Undo",
  noCompatibleModel: "None of your models can edit images.",
  noCompatibleModelLocked: "Image editing needs a paid-plan model.",
  addEditModel: "Add a model that can edit",
  seePlans: "See plans",
  switchModel: "Switch model",
  capabilityEdit: "Editing",
  capabilityEditTitle: "Accepts a source image (image-to-image)",
  incompatibleOption: "Text-to-image only",
  active: "Active",
  editing: "Editing",
  fromParent: "From #{number}",
  fromReference: "From reference",
  variationLabel: "Variation #{number}",
  variationsHint: "Click a variation to show it and keep editing from it.",
  clearHistory: "Clear history",
  backToVariation: "Back to variation #{number}",
  variationMissing: "That variation is no longer available.",
  generateNewHint: "Start from scratch (your variations are kept)",
  lineage: "Edit history",
  holdCount: "{count} variations on hold",
  holdCountOne: "1 variation on hold",
  holdHint:
    "They're temporary: save the one you want to keep. The rest are deleted when you leave.",
  heldBadge: "Unsaved",
  saveAsset: "Save asset",
  saveAssetNumber: "Save #{number} as asset",
  saving: "Saving…",
  savedTitle: "Saved to your assets",
  viewAssets: "View assets",
  editSavedAsset: "Keep editing",
  saveConfirmTitle: "Save variation #{number}?",
  saveConfirmDescription:
    "It will be added to your assets. The other {count} variations of this session will be deleted.",
  saveConfirmDescriptionOne:
    "It will be added to your assets. The other variation of this session will be deleted.",
  saveConfirm: "Save and discard the rest",
  saveFailed: "Couldn't save the asset. Try again.",
  savedToast:
    "Saved to your assets. {count} unsaved variations were discarded.",
  savedToastOnly: "Saved to your assets.",
  leaveTitle: "You haven't saved any asset yet",
  leaveDescription:
    "This session has {count} unsaved variations. If you leave now, they will be permanently deleted.",
  leaveDescriptionOne:
    "This session has 1 unsaved variation. If you leave now, it will be permanently deleted.",
  leaveDescriptionGenerating:
    "A variation is still being generated and nothing has been saved yet. If you leave now, the session will be deleted.",
  leaveStay: "Stay and save an asset",
  leaveAnyway: "Leave and discard",
  clearHistoryTitle: "Discard all variations?",
  clearHistoryDescription:
    "The unsaved variations of this session will be deleted. This can't be undone.",
  clearHistoryConfirm: "Discard all",
  discardFailed: "Couldn't discard the variations. Try again.",
  fromAsset: "From saved asset",
  editingAsset: "Editing your saved asset",
  drawerHoldNotice: "Temporary until you save one",
  sendToVideo: "Animate in video",
  sendToVideoTitle: "Use this image as the first frame of a video",
  sentToVideo: "Image sent to the video generator",
  capabilityImageToVideo: "Image → video",
  capabilityImageToVideoTitle: "Can start from an image (image-to-video)",
  capabilityImageRequired: "Needs image",
  capabilityImageRequiredTitle: "Only works with a starting image",
  incompatibleVideoOption: "Text-to-video only",
  videoModelIncompatible: "{model} can't start from an image.",
} as const;

export type ThumbnailEditCopyKey = keyof typeof en;
type CopyTable = Record<ThumbnailEditCopyKey, string>;

const es: CopyTable = {
  sourceTitle: "Imagen de origen",
  sourceHint:
    "Sube una imagen o elige una variación para editarla con tu prompt.",
  editingVariation: "Editando variación #{number}",
  usingReference: "Usando tu imagen de referencia",
  usingReferenceUrl: "Usando una imagen desde URL",
  instructionHint:
    "El modelo aplica tu prompt a esta imagen y conserva su composición.",
  img2imgHint: "Tu prompt se aplica sobre esta imagen.",
  removeSource: "Quitar origen",
  editThisImage: "Editar esta imagen",
  applyEdit: "Aplicar edición",
  editPromptPlaceholder:
    "Describe el cambio, p. ej. fondo rojo, añade una cara de sorpresa…",
  orUseUrl: "O pega la URL de una imagen",
  useUrl: "Usar",
  invalidUrl: "Introduce una URL https válida de una imagen.",
  fileTooLarge: "La imagen es demasiado grande (máx. {max} MB).",
  fileInvalid: "Usa una imagen PNG, JPEG o WebP.",
  pickVariationHint:
    "Consejo: selecciona una variación para seguir editándola.",
  strength: "Intensidad del cambio",
  strengthHint: "Bajo conserva más del original; alto cambia más.",
  modelIncompatible: "{model} no admite edición de imágenes.",
  autoSwitched: "Cambiamos a {model}, que admite edición de imágenes.",
  restoredModel: "Volvimos a {model} para texto a imagen.",
  undo: "Deshacer",
  noCompatibleModel: "Ninguno de tus modelos admite edición de imágenes.",
  noCompatibleModelLocked:
    "La edición de imágenes requiere un modelo de un plan de pago.",
  addEditModel: "Añade un modelo con edición",
  seePlans: "Ver planes",
  switchModel: "Cambiar modelo",
  capabilityEdit: "Edición",
  capabilityEditTitle: "Acepta una imagen de origen (imagen a imagen)",
  incompatibleOption: "Solo texto a imagen",
  active: "Activa",
  editing: "Editando",
  fromParent: "De #{number}",
  fromReference: "Desde referencia",
  variationLabel: "Variación #{number}",
  variationsHint: "Haz clic en una variación para verla y seguir editándola.",
  clearHistory: "Borrar historial",
  backToVariation: "Volver a la variación #{number}",
  variationMissing: "Esa variación ya no está disponible.",
  generateNewHint: "Empezar de cero (tus variaciones se conservan)",
  lineage: "Historial de ediciones",
  holdCount: "{count} variaciones en espera",
  holdCountOne: "1 variación en espera",
  holdHint:
    "Son temporales: guarda la que quieras conservar. El resto se elimina al salir.",
  heldBadge: "Sin guardar",
  saveAsset: "Guardar asset",
  saveAssetNumber: "Guardar #{number} como asset",
  saving: "Guardando…",
  savedTitle: "Guardado en tus assets",
  viewAssets: "Ver assets",
  editSavedAsset: "Seguir editando",
  saveConfirmTitle: "¿Guardar la variación #{number}?",
  saveConfirmDescription:
    "Se añadirá a tus assets. Las otras {count} variaciones de esta sesión se eliminarán.",
  saveConfirmDescriptionOne:
    "Se añadirá a tus assets. La otra variación de esta sesión se eliminará.",
  saveConfirm: "Guardar y descartar el resto",
  saveFailed: "No se pudo guardar el asset. Inténtalo de nuevo.",
  savedToast:
    "Guardado en tus assets. Se descartaron {count} variaciones sin guardar.",
  savedToastOnly: "Guardado en tus assets.",
  leaveTitle: "Aún no has guardado ningún asset",
  leaveDescription:
    "Esta sesión tiene {count} variaciones sin guardar. Si sales ahora, se eliminarán definitivamente.",
  leaveDescriptionOne:
    "Esta sesión tiene 1 variación sin guardar. Si sales ahora, se eliminará definitivamente.",
  leaveDescriptionGenerating:
    "Todavía se está generando una variación y no has guardado nada. Si sales ahora, la sesión se eliminará.",
  leaveStay: "Quedarme y guardar un asset",
  leaveAnyway: "Salir y descartar",
  clearHistoryTitle: "¿Descartar todas las variaciones?",
  clearHistoryDescription:
    "Las variaciones sin guardar de esta sesión se eliminarán. No se puede deshacer.",
  clearHistoryConfirm: "Descartar todo",
  discardFailed:
    "No se pudieron descartar las variaciones. Inténtalo de nuevo.",
  fromAsset: "Desde asset guardado",
  editingAsset: "Editando tu asset guardado",
  drawerHoldNotice: "Temporales hasta que guardes una",
  sendToVideo: "Animar en video",
  sendToVideoTitle: "Usar esta imagen como primer fotograma de un video",
  sentToVideo: "Imagen enviada al generador de video",
  capabilityImageToVideo: "Imagen → video",
  capabilityImageToVideoTitle: "Puede partir de una imagen (imagen a video)",
  capabilityImageRequired: "Requiere imagen",
  capabilityImageRequiredTitle: "Solo funciona con una imagen inicial",
  incompatibleVideoOption: "Solo texto a video",
  videoModelIncompatible: "{model} no puede partir de una imagen.",
};

const pt: CopyTable = {
  sourceTitle: "Imagem de origem",
  sourceHint:
    "Envie uma imagem ou escolha uma variação para editá-la com seu prompt.",
  editingVariation: "Editando variação #{number}",
  usingReference: "Usando sua imagem de referência",
  usingReferenceUrl: "Usando uma imagem de uma URL",
  instructionHint:
    "O modelo aplica seu prompt a esta imagem e mantém a composição.",
  img2imgHint: "Seu prompt é aplicado sobre esta imagem.",
  removeSource: "Remover origem",
  editThisImage: "Editar esta imagem",
  applyEdit: "Aplicar edição",
  editPromptPlaceholder:
    "Descreva a mudança, ex.: fundo vermelho, adicione um rosto surpreso…",
  orUseUrl: "Ou cole a URL de uma imagem",
  useUrl: "Usar",
  invalidUrl: "Informe uma URL https válida de imagem.",
  fileTooLarge: "A imagem é grande demais (máx. {max} MB).",
  fileInvalid: "Use uma imagem PNG, JPEG ou WebP.",
  pickVariationHint: "Dica: selecione uma variação para continuar editando.",
  strength: "Intensidade da mudança",
  strengthHint: "Baixo mantém mais do original; alto muda mais.",
  modelIncompatible: "{model} não suporta edição de imagens.",
  autoSwitched: "Mudamos para {model}, que suporta edição de imagens.",
  restoredModel: "Voltamos para {model} para texto para imagem.",
  undo: "Desfazer",
  noCompatibleModel: "Nenhum dos seus modelos suporta edição de imagens.",
  noCompatibleModelLocked:
    "A edição de imagens requer um modelo de plano pago.",
  addEditModel: "Adicione um modelo com edição",
  seePlans: "Ver planos",
  switchModel: "Trocar modelo",
  capabilityEdit: "Edição",
  capabilityEditTitle: "Aceita uma imagem de origem (imagem para imagem)",
  incompatibleOption: "Somente texto para imagem",
  active: "Ativa",
  editing: "Editando",
  fromParent: "De #{number}",
  fromReference: "Da referência",
  variationLabel: "Variação #{number}",
  variationsHint:
    "Clique em uma variação para vê-la e continuar editando a partir dela.",
  clearHistory: "Limpar histórico",
  backToVariation: "Voltar para a variação #{number}",
  variationMissing: "Essa variação não está mais disponível.",
  generateNewHint: "Começar do zero (suas variações são mantidas)",
  lineage: "Histórico de edições",
  holdCount: "{count} variações em espera",
  holdCountOne: "1 variação em espera",
  holdHint:
    "São temporárias: salve a que quiser manter. O resto é excluído ao sair.",
  heldBadge: "Não salvo",
  saveAsset: "Salvar asset",
  saveAssetNumber: "Salvar #{number} como asset",
  saving: "Salvando…",
  savedTitle: "Salvo nos seus assets",
  viewAssets: "Ver assets",
  editSavedAsset: "Continuar editando",
  saveConfirmTitle: "Salvar a variação #{number}?",
  saveConfirmDescription:
    "Ela será adicionada aos seus assets. As outras {count} variações desta sessão serão excluídas.",
  saveConfirmDescriptionOne:
    "Ela será adicionada aos seus assets. A outra variação desta sessão será excluída.",
  saveConfirm: "Salvar e descartar o resto",
  saveFailed: "Não foi possível salvar o asset. Tente novamente.",
  savedToast:
    "Salvo nos seus assets. {count} variações não salvas foram descartadas.",
  savedToastOnly: "Salvo nos seus assets.",
  leaveTitle: "Você ainda não salvou nenhum asset",
  leaveDescription:
    "Esta sessão tem {count} variações não salvas. Se sair agora, elas serão excluídas definitivamente.",
  leaveDescriptionOne:
    "Esta sessão tem 1 variação não salva. Se sair agora, ela será excluída definitivamente.",
  leaveDescriptionGenerating:
    "Uma variação ainda está sendo gerada e nada foi salvo. Se sair agora, a sessão será excluída.",
  leaveStay: "Ficar e salvar um asset",
  leaveAnyway: "Sair e descartar",
  clearHistoryTitle: "Descartar todas as variações?",
  clearHistoryDescription:
    "As variações não salvas desta sessão serão excluídas. Não é possível desfazer.",
  clearHistoryConfirm: "Descartar tudo",
  discardFailed: "Não foi possível descartar as variações. Tente novamente.",
  fromAsset: "Do asset salvo",
  editingAsset: "Editando seu asset salvo",
  drawerHoldNotice: "Temporárias até salvar uma",
  sendToVideo: "Animar em vídeo",
  sendToVideoTitle: "Usar esta imagem como primeiro quadro de um vídeo",
  sentToVideo: "Imagem enviada ao gerador de vídeo",
  capabilityImageToVideo: "Imagem → vídeo",
  capabilityImageToVideoTitle: "Pode começar de uma imagem (imagem para vídeo)",
  capabilityImageRequired: "Requer imagem",
  capabilityImageRequiredTitle: "Só funciona com uma imagem inicial",
  incompatibleVideoOption: "Somente texto para vídeo",
  videoModelIncompatible: "{model} não pode começar de uma imagem.",
};

export const THUMBNAIL_EDIT_COPY: Record<"en" | "es" | "pt", CopyTable> = {
  en,
  es,
  pt,
};

export type CopyVars = Record<string, string | number>;

/** Replaces `{name}` placeholders (unknown ones are left as-is). */
export function formatCopy(template: string, vars?: CopyVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

/** Fallback text for a key in the given locale (English if unknown). */
export function fallbackCopy(
  locale: string | undefined,
  key: ThumbnailEditCopyKey,
): string {
  const lang = (locale ?? "en").slice(0, 2) as keyof typeof THUMBNAIL_EDIT_COPY;
  return (THUMBNAIL_EDIT_COPY[lang] ?? en)[key] ?? en[key];
}
