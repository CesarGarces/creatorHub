"use client";

import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import Link from "next/link";
import { Clapperboard } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useToolsStore } from "@/store/tools.store";
import { useCreditsStore } from "@/store/credits.store";
import {
  selectHasUnsavedHold,
  useGenerationStore,
  type PendingGeneration,
} from "@/store/generation.store";
import { HoldStatusBar } from "@/components/thumbnail/hold-status-bar";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import {
  discardWorkflow,
  discardWorkflowOnLeave,
  flushPendingWorkflowDiscards,
  saveHeldImage,
} from "@/lib/thumbnail/hold-api";
import api from "@/lib/api";
import {
  ActionConfirmDialog,
  Button,
  Badge,
  EmptyState,
  LoadingSpinner,
} from "@creator-hub/ui";
import { TopBar } from "@/components/layout/top-bar";
import { LiquidEtherBackground } from "@/components/animations";
import { UpgradeModal } from "@/components/modals/upgrade-modal";
import { useToolQueryParams } from "@/hooks/use-tool-query-params";
import {
  MODEL_SETTINGS_HREF,
  ProviderSelect,
  type ModelOption,
} from "@/components/provider-select";
import { SourceImagePanel } from "@/components/thumbnail/source-image-panel";
import { VariationsDrawer } from "@/components/thumbnail/variations-drawer";
import { useThumbnailEditText } from "@/hooks/use-thumbnail-edit-text";
import { getLineage, type Variation } from "@/lib/thumbnail/variation-tree";
import {
  assetAsVideoSource,
  referenceAsVideoSource,
  useSendToVideo,
  variationAsVideoSource,
} from "@/lib/video/send-to-video";
import type { VideoSourceAttachment } from "@/lib/video/video-source";
import {
  compatibilityGap,
  getModelCapabilities,
  pickCompatibleModel,
} from "@/lib/thumbnail/model-capabilities";
import { useI18n } from "@/i18n/i18n-provider";
import { localizeError } from "@/i18n/errors";
import type { TranslationKey } from "@/i18n/translate";

interface GeneratePayload {
  prompt: string;
  negativePrompt?: string;
  style?: string;
  provider?: string;
  width?: number;
  height?: number;
  aspectRatio?: string;
  /** Generation session: results are held under it until one is saved. */
  workflowId?: string;
  /** Held variation or saved asset to edit (image-to-image). */
  parentImageId?: string;
  /** Uploaded (data URI) or https reference image. */
  sourceImageUrl?: string;
  /** Denoising strength for img2img models. */
  strength?: number;
}

/** The API rejected the request because the model can't take an image. */
function isUnsupportedEditError(error: unknown): boolean {
  const message = (error as { message?: string } | null)?.message ?? "";
  return /image-to-image|can't edit images/i.test(message);
}

const stylePresets: { id: string; labelKey: TranslationKey; emoji: string }[] =
  [
    { id: "bold", labelKey: "thumbnail.styles.bold", emoji: "🎨" },
    { id: "minimal", labelKey: "thumbnail.styles.minimal", emoji: "✨" },
    { id: "gaming", labelKey: "thumbnail.styles.gaming", emoji: "🎮" },
    { id: "cinematic", labelKey: "thumbnail.styles.cinematic", emoji: "🎬" },
    { id: "tutorial", labelKey: "thumbnail.styles.tutorial", emoji: "📚" },
    { id: "reaction", labelKey: "thumbnail.styles.reaction", emoji: "😲" },
  ];

const planVariants: Record<string, "free" | "primary" | "premium"> = {
  FREE: "free",
  PAY_AS_YOU_GO: "primary",
  PREMIUM: "premium",
  STARTER: "primary",
  PRO: "premium",
};

const aspectRatios = [
  { id: "1:1", label: "1:1", width: 1024, height: 1024, iconClass: "w-8 h-8" },
  { id: "3:4", label: "3:4", width: 768, height: 1024, iconClass: "w-6 h-8" },
  { id: "4:3", label: "4:3", width: 1024, height: 768, iconClass: "w-8 h-6" },
  { id: "9:16", label: "9:16", width: 720, height: 1280, iconClass: "w-5 h-8" },
  { id: "16:9", label: "16:9", width: 1280, height: 720, iconClass: "w-8 h-5" },
];

export default function ThumbnailGeneratorPage() {
  const params = useParams();
  const router = useRouter();
  const { t, tOptional } = useI18n();
  const { tools, fetchTools } = useToolsStore();
  const {
    balance,
    plan,
    isLoading: creditsLoading,
    isHydrated: creditsHydrated,
    fetchBalance,
  } = useCreditsStore();
  const {
    status,
    resultUrl: imageUrl,
    error: generationError,
    prompt,
    negativePrompt,
    style,
    aiProvider,
    width,
    height,
    variations,
    activeVariationId,
    editSource,
    strength,
    setPrompt,
    setNegativePrompt,
    setStyle,
    setAiProvider,
    setProviderSlug,
    setDimensions,
    setStrength,
    setReferenceImage,
    editActiveVariation,
    clearEditSource,
    selectVariation,
    startFresh,
    startGeneration,
    setFailed,
    workflowId,
    savedAsset,
    completeSave,
    discardHold,
    editSavedAsset,
  } = useGenerationStore();
  const hasUnsavedHold = useGenerationStore(selectHasUnsavedHold);
  const queryClient = useQueryClient();
  const editText = useThumbnailEditText();
  const pendingRef = useRef<PendingGeneration | null>(null);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [showVariations, setShowVariations] = useState(false);

  const promptFromUrl = useToolQueryParams();

  useEffect(() => {
    fetchTools();
    fetchBalance();
  }, [fetchTools, fetchBalance]);

  useEffect(() => {
    if (promptFromUrl) {
      setPrompt(promptFromUrl);
    }
  }, [promptFromUrl, setPrompt]);

  // Cleanup URL params on unmount
  useEffect(() => {
    return () => {
      // Clear any remaining URL params when leaving the page
      const url = new URL(window.location.href);
      url.searchParams.delete("prompt");
      url.searchParams.delete("description");
      window.history.replaceState({}, "", url.pathname);
    };
  }, []);

  useEffect(() => {
    if (
      creditsHydrated &&
      !creditsLoading &&
      balance === 0 &&
      plan === "FREE"
    ) {
      setShowUpgradeModal(true);
    }
  }, [creditsHydrated, creditsLoading, balance, plan]);

  const _tool = tools.find((t) => t.id === params.id);

  // ─── Models & capabilities ───────────────────────────────────────────────
  // The models listed in the selector (user's menu, favorites first).
  const [menuModels, setMenuModels] = useState<ModelOption[]>([]);
  const selectedModel = useMemo(
    () => menuModels.find((m) => m.modelId === aiProvider) ?? null,
    [menuModels, aiProvider],
  );
  const selectedModelCost = selectedModel?.creditCost ?? 0;
  const capabilities = selectedModel
    ? getModelCapabilities(selectedModel)
    : null;

  // ─── Variations & edit source ────────────────────────────────────────────
  const activeVariation = useMemo(
    () => variations.find((v) => v.id === activeVariationId) ?? null,
    [variations, activeVariationId],
  );
  const sourceVariation = useMemo(
    () =>
      editSource?.kind === "variation"
        ? (variations.find((v) => v.id === editSource.variationId) ?? null)
        : null,
    [variations, editSource],
  );
  const lineage = useMemo(
    () => (sourceVariation ? getLineage(variations, sourceVariation.id) : []),
    [variations, sourceVariation],
  );
  const isEditing = !!editSource;
  const sourcePreviewUrl =
    editSource?.kind === "variation"
      ? (sourceVariation?.url ?? null)
      : (editSource?.url ?? null);

  // ─── Hold: save one variation as an asset, or discard the session ───────
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const [saving, setSaving] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  // Sessions discarded while a previous page was unloading, if the browser
  // dropped that request.
  useEffect(() => {
    void flushPendingWorkflowDiscards();
  }, []);

  const saveActiveVariation = async () => {
    if (!activeVariation?.imageId || saving) return;
    setSaving(true);
    try {
      const { asset, discarded } = await saveHeldImage(activeVariation.imageId);
      completeSave(asset);
      setConfirmSave(false);
      void queryClient.invalidateQueries({ queryKey: ["images"] });
      toast.success(
        discarded > 0
          ? editText("savedToast", { count: discarded })
          : editText("savedToastOnly"),
      );
    } catch (error) {
      toast.error(
        localizeError(error, "thumbnail.failed") || editText("saveFailed"),
      );
    } finally {
      setSaving(false);
    }
  };

  const requestSave = () => {
    if (!activeVariation) return;
    // Saving keeps only this one: confirm when others would be discarded.
    if (variations.length > 1) setConfirmSave(true);
    else void saveActiveVariation();
  };

  const clearHistory = async () => {
    setClearing(true);
    try {
      await discardWorkflow(workflowId);
      discardHold();
      setConfirmClear(false);
      setShowVariations(false);
    } catch {
      toast.error(editText("discardFailed"));
    } finally {
      setClearing(false);
    }
  };

  // Unsaved held variations (or a result on its way): confirm before leaving
  // — in-app links and router navigation get the dialog below, refresh/close
  // the browser's prompt. Leaving discards the session server-side.
  const leave = useLeaveGuard({
    active: hasUnsavedHold,
    onLeave: () => {
      discardWorkflowOnLeave(useGenerationStore.getState().workflowId);
      discardHold();
    },
  });
  const heldCount = variations.length;

  // ─── "Animate in video" (image-to-video) ─────────────────────────────────
  // The session on hold is kept: the user can come back and save it.
  const sendToVideo = useSendToVideo();
  const openInVideo = (source: VideoSourceAttachment | null) => {
    if (!source) {
      toast.error(editText("variationMissing"));
      return;
    }
    toast.success(editText("sentToVideo"));
    sendToVideo(source);
  };
  const sendVariationToVideo = (variation: Variation | null) =>
    openInVideo(variation ? variationAsVideoSource(variation) : null);
  const sendEditSourceToVideo = () => {
    if (!editSource) return;
    if (editSource.kind === "variation") {
      sendVariationToVideo(sourceVariation);
    } else if (editSource.kind === "asset") {
      openInVideo(
        assetAsVideoSource({ id: editSource.assetId, url: editSource.url }),
      );
    } else {
      openInVideo(referenceAsVideoSource(editSource));
    }
  };

  // The source variation left the history (cleared/pruned): stop editing it.
  useEffect(() => {
    if (editSource?.kind === "variation" && !sourceVariation) {
      clearEditSource();
    }
  }, [editSource, sourceVariation, clearEditSource]);

  const compatibleModel = useMemo(
    () => pickCompatibleModel(menuModels, "imageToImage", plan),
    [menuModels, plan],
  );
  const editGap = useMemo(
    () => compatibilityGap(menuModels, "imageToImage", plan),
    [menuModels, plan],
  );
  // A source image is set but the selected model can't take it.
  const editBlocked =
    isEditing && !!selectedModel && !capabilities?.imageToImage;

  const selectModel = useCallback(
    (model: ModelOption) => {
      setAiProvider(model.modelId);
      setProviderSlug(model.providerSlug);
    },
    [setAiProvider, setProviderSlug],
  );

  // When editing needs a different model we switch automatically (with
  // undo), and switch back once the user returns to text-to-image.
  const autoSwitchRef = useRef<{ from: ModelOption; to: string } | null>(null);

  const generateMutation = useMutation({
    mutationFn: async (payload: GeneratePayload) => {
      return api.post<{
        success: boolean;
        data: { jobId: string; parentImageId?: string | null };
      }>("/tools/thumbnail-generator/generate", payload);
    },
    onSuccess: (response) => {
      const jobId = response?.data?.jobId;
      if (!jobId) {
        toast.error(t("toolShared.noJobId"));
        return;
      }
      startGeneration(
        "thumbnail-generator",
        jobId,
        pendingRef.current ?? undefined,
      );
      pendingRef.current = null;
    },
    onError: (error: any) => {
      pendingRef.current = null;
      const message = localizeError(error, "thumbnail.failed");
      if (isUnsupportedEditError(error)) {
        // Nothing was generated: keep the canvas, offer a compatible model.
        toast.error(message, {
          action: compatibleModel
            ? {
                label: editText("switchModel"),
                onClick: () => selectModel(compatibleModel),
              }
            : undefined,
        });
        return;
      }
      setFailed(message);
      toast.error(message);
    },
  });

  const isProcessing =
    status === "GENERATING" ||
    status === "REVEALING" ||
    generateMutation.isPending;

  useEffect(() => {
    if (!editBlocked || isProcessing || !compatibleModel || !selectedModel) {
      return;
    }
    const from = selectedModel;
    autoSwitchRef.current = { from, to: compatibleModel.modelId };
    selectModel(compatibleModel);
    toast.info(
      editText("autoSwitched", { model: compatibleModel.displayName }),
      {
        id: "thumbnail-model-switch",
        action: {
          label: editText("undo"),
          onClick: () => {
            autoSwitchRef.current = null;
            clearEditSource();
            selectModel(from);
          },
        },
      },
    );
  }, [
    editBlocked,
    isProcessing,
    compatibleModel,
    selectedModel,
    selectModel,
    clearEditSource,
    editText,
  ]);

  useEffect(() => {
    const auto = autoSwitchRef.current;
    if (isEditing || !auto) return;
    autoSwitchRef.current = null;
    // The user picked another model meanwhile: respect it.
    if (aiProvider !== auto.to) return;
    const from = menuModels.find((m) => m.modelId === auto.from.modelId);
    if (!from) return;
    selectModel(from);
    toast.info(editText("restoredModel", { model: from.displayName }), {
      id: "thumbnail-model-switch",
    });
  }, [isEditing, aiProvider, menuModels, selectModel, editText]);

  const handleGenerate = () => {
    if (!prompt.trim() || isProcessing) return;
    if (editBlocked) {
      toast.error(
        editText("modelIncompatible", {
          model: selectedModel?.displayName ?? aiProvider,
        }),
      );
      return;
    }
    const matchedRatio = aspectRatios.find(
      (ar) => ar.width === width && ar.height === height,
    );
    const payload: GeneratePayload = {
      prompt,
      negativePrompt,
      style,
      provider: aiProvider,
      width,
      height,
      aspectRatio: matchedRatio?.id || "16:9",
      workflowId,
    };
    let pending: PendingGeneration = {
      parentId: null,
      sourceKind: "text",
      prompt,
      modelId: aiProvider || null,
      width,
      height,
    };

    if (editSource?.kind === "variation") {
      if (!sourceVariation?.imageId) {
        toast.error(editText("variationMissing"));
        clearEditSource();
        return;
      }
      payload.parentImageId = sourceVariation.imageId;
      pending = {
        ...pending,
        parentId: sourceVariation.id,
        sourceKind: "variation",
      };
    } else if (editSource?.kind === "asset") {
      // A saved asset: the new session starts from it (not linked in the tree).
      payload.parentImageId = editSource.assetId;
      pending = { ...pending, sourceKind: "asset" };
    } else if (editSource) {
      payload.sourceImageUrl = editSource.url;
      pending = { ...pending, sourceKind: editSource.kind };
    }
    if (editSource && capabilities?.strength) {
      payload.strength = strength;
    }

    // The history is kept: the result is appended (linked to its parent).
    pendingRef.current = pending;
    generateMutation.reset();
    generateMutation.mutate(payload);
  };

  return (
    <>
      <TopBar
        breadcrumbs={[
          { label: t("nav.tools"), href: "/tools" },
          { label: t("toolCatalog.thumbnail-generator.name") },
        ]}
        actions={
          <div className="flex items-center gap-2">
            {variations.length > 0 && (
              <button
                data-testid="variations-toggle"
                onClick={() => setShowVariations(!showVariations)}
                aria-label={t("toolShared.variations")}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 pointer-coarse:min-h-11 text-sm font-medium transition-all cursor-pointer sm:px-3 ${
                  showVariations
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-surface-elevated text-text-muted hover:border-primary/50 hover:bg-primary/5"
                }`}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <rect x="14" y="14" width="7" height="7" rx="1" />
                </svg>
                <span className="hidden sm:inline">
                  {t("toolShared.variations")}
                </span>
                <span className="rounded-full bg-primary/20 px-1.5 text-xs sm:ml-1">
                  {variations.length}
                </span>
              </button>
            )}
            {selectedModelCost > 0 && (
              <Badge variant="primary" size="sm">
                {t("common.credits.cost", { count: selectedModelCost })}
              </Badge>
            )}
            {plan && planVariants[plan] && (
              <Badge
                variant={planVariants[plan]}
                size="sm"
                className="hidden md:inline-flex"
              >
                {tOptional(`common.plans.${plan}`, plan)}
              </Badge>
            )}
          </div>
        }
      />
      {/* Phones/tablets: controls, then the preview below (stacked, page
          scroll). lg+: fixed-height split view as before. */}
      <div
        data-full-height
        className="flex flex-col lg:flex-row lg:h-[calc(100dvh-3.5rem)]"
      >
        {/* Left Panel - Controls */}
        <div className="w-full border-b border-border bg-surface p-4 sm:p-5 space-y-6 flex-shrink-0 lg:w-80 lg:border-b-0 lg:border-r lg:overflow-y-auto lg:overscroll-contain">
          <div>
            <label className="block text-sm font-medium text-text-muted mb-2">
              {t("toolShared.prompt")}
            </label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                isEditing
                  ? editText("editPromptPlaceholder")
                  : t("thumbnail.promptPlaceholder")
              }
              disabled={isProcessing}
              className="w-full h-32 rounded-lg border border-border bg-surface-elevated px-3 py-2.5 text-sm text-text placeholder:text-text-dim outline-none focus:border-primary focus:ring-1 focus:ring-primary resize-none transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text-muted mb-2">
              {t("thumbnail.negativePrompt")}
            </label>
            <input
              value={negativePrompt}
              onChange={(e) => setNegativePrompt(e.target.value)}
              placeholder={t("thumbnail.negativePlaceholder")}
              disabled={isProcessing}
              className="w-full rounded-lg border border-border bg-surface-elevated px-3 py-2.5 text-sm text-text placeholder:text-text-dim outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text-muted mb-3">
              {t("toolShared.aspectRatio")}
            </label>
            <div
              className="flex gap-1.5"
              role="radiogroup"
              aria-label={t("toolShared.aspectRatioGroup")}
            >
              {aspectRatios.map((ar) => {
                const isSelected = width === ar.width && height === ar.height;
                return (
                  <button
                    key={ar.id}
                    role="radio"
                    aria-checked={isSelected}
                    aria-label={t("toolShared.aspectRatioOption", {
                      ratio: ar.label,
                    })}
                    onClick={() =>
                      !isProcessing && setDimensions(ar.width, ar.height)
                    }
                    disabled={isProcessing}
                    className={`flex flex-col items-center justify-center gap-1 rounded-lg border transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-w-[48px] h-16 ${
                      isSelected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-surface-elevated text-text-dim hover:border-primary/50 hover:bg-primary/5 hover:text-text-muted"
                    }`}
                  >
                    <div
                      className={`rounded-sm transition-colors ${
                        isSelected ? "bg-primary" : "bg-current opacity-30"
                      }`}
                      style={{
                        width:
                          ar.id === "1:1"
                            ? 20
                            : ar.id === "4:3" || ar.id === "16:9"
                              ? 24
                              : 14,
                        height:
                          ar.id === "1:1"
                            ? 20
                            : ar.id === "3:4" || ar.id === "9:16"
                              ? 24
                              : 14,
                      }}
                    />
                    <span className="text-[11px] font-semibold leading-none">
                      {ar.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-text-muted mb-3">
              {t("toolShared.style")}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {stylePresets.map((s) => (
                <button
                  key={s.id}
                  onClick={() => !isProcessing && setStyle(s.id)}
                  disabled={isProcessing}
                  className={`flex items-center gap-2 rounded-lg border p-2.5 text-xs font-medium transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    style === s.id
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-surface-elevated text-text-muted hover:border-primary/50 hover:bg-primary/5"
                  }`}
                >
                  <span>{s.emoji}</span>
                  <span>{t(s.labelKey)}</span>
                </button>
              ))}
            </div>
          </div>

          <ProviderSelect
            toolModes={["image"]}
            value={aiProvider}
            onChange={(_modelId, model) => {
              // A manual pick replaces any automatic switch.
              if (autoSwitchRef.current?.to !== model.modelId) {
                autoSwitchRef.current = null;
              }
              selectModel(model);
            }}
            onModelsChange={setMenuModels}
            requiredCapability={isEditing ? "imageToImage" : undefined}
            disabled={isProcessing}
            label={t("toolShared.aiProvider")}
          />

          {editBlocked && !compatibleModel && (
            <div
              role="alert"
              className="rounded-lg border border-warning/30 bg-warning/5 p-3 space-y-2"
            >
              <p className="text-xs font-medium text-warning">
                {editText("modelIncompatible", {
                  model: selectedModel?.displayName ?? aiProvider,
                })}
              </p>
              <p className="text-xs text-text-muted">
                {editGap === "locked"
                  ? editText("noCompatibleModelLocked")
                  : editText("noCompatibleModel")}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {editGap === "locked" ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setShowUpgradeModal(true)}
                  >
                    {editText("seePlans")}
                  </Button>
                ) : (
                  <Link
                    href={MODEL_SETTINGS_HREF}
                    className="text-xs font-medium text-primary underline underline-offset-2"
                  >
                    {editText("addEditModel")}
                  </Link>
                )}
                <Button variant="ghost" size="sm" onClick={clearEditSource}>
                  {editText("removeSource")}
                </Button>
              </div>
            </div>
          )}

          <SourceImagePanel
            editSource={editSource}
            sourceVariation={sourceVariation}
            lineage={lineage}
            activeVariation={activeVariation}
            editMode={capabilities?.editMode ?? null}
            showStrength={isEditing && !!capabilities?.strength}
            strength={strength}
            onStrengthChange={setStrength}
            onReference={(url, kind) => setReferenceImage(url, kind)}
            onRemove={clearEditSource}
            onEditActive={editActiveVariation}
            onSelectVariation={(id) => selectVariation(id)}
            onSendToVideo={editSource ? sendEditSourceToVideo : undefined}
            disabled={isProcessing}
            text={editText}
          />

          <div className="pt-2">
            <Button
              data-testid="thumbnail-generate"
              variant="glow"
              size="lg"
              className="w-full"
              isLoading={isProcessing}
              disabled={
                !prompt.trim() ||
                !creditsHydrated ||
                balance < (selectedModelCost || 1) ||
                isProcessing ||
                (editBlocked && !compatibleModel)
              }
              onClick={handleGenerate}
            >
              {isProcessing
                ? t("common.actions.generating")
                : isEditing
                  ? editText("applyEdit")
                  : t("thumbnail.generate")}
            </Button>
            {creditsHydrated && balance < (selectedModelCost || 1) && (
              <p className="mt-2 text-xs text-error text-center">
                {t("toolShared.insufficientCredits")}{" "}
                <button
                  onClick={() => router.push("/credits")}
                  className="underline cursor-pointer"
                >
                  {t("toolShared.buyMore")}
                </button>
              </p>
            )}
          </div>

          {creditsHydrated &&
            !creditsLoading &&
            balance === 0 &&
            plan === "FREE" && (
              <div className="rounded-lg border border-warning/30 bg-warning/5 p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-warning">⚠️</span>
                  <span className="text-sm font-medium text-warning">
                    {t("toolShared.noCreditsTitle")}
                  </span>
                </div>
                <p className="text-xs text-text-muted">
                  {t("toolShared.noCreditsDescription")}
                </p>
                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  onClick={() => setShowUpgradeModal(true)}
                >
                  {t("toolShared.recharge")}
                </Button>
              </div>
            )}
        </div>

        {/* Center - Preview */}
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-4 sm:p-8 bg-bg overflow-hidden h-[min(70dvh,40rem)] min-h-[22rem] lg:h-auto lg:min-h-0">
          <div className="w-full max-w-5xl shrink-0 empty:hidden">
            <HoldStatusBar
              ref={saveButtonRef}
              heldCount={heldCount}
              activeVariation={activeVariation}
              savedAsset={savedAsset}
              saving={saving}
              disabled={isProcessing}
              onSave={requestSave}
              onEditSavedAsset={editSavedAsset}
              text={editText}
            />
          </div>
          {/* With the hold bar shown, the canvas sits right under it. */}
          <div
            className={`flex min-h-0 w-full flex-1 justify-center ${
              heldCount > 0 || savedAsset ? "items-start" : "items-center"
            }`}
          >
            <div
              className="relative"
              style={{
                aspectRatio: `${width} / ${height}`,
                maxWidth: "100%",
                maxHeight: "100%",
                width: height > width ? "auto" : "100%",
                height: height > width ? "100%" : "auto",
              }}
            >
              <LiquidEtherBackground />

              {status === "IDLE" && !imageUrl && !sourcePreviewUrl && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <EmptyState
                    icon="🎨"
                    title={t("thumbnail.emptyTitle")}
                    description={t("thumbnail.emptyDescription")}
                  />
                </div>
              )}

              {/* Source being edited: shown under the spinner, or as the
                starting point before the first edit of a reference image. */}
              {sourcePreviewUrl &&
                (status === "GENERATING" ||
                  status === "REVEALING" ||
                  (status === "IDLE" && !imageUrl)) && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 animate-fade-in">
                    <img
                      src={sourcePreviewUrl}
                      alt=""
                      className={`max-h-full w-full rounded-xl object-contain ${
                        status === "IDLE"
                          ? "opacity-70"
                          : "opacity-25 blur-[1px]"
                      }`}
                    />
                    {status === "IDLE" && (
                      <span className="absolute bottom-3 rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-white">
                        {sourceVariation
                          ? editText("editingVariation", {
                              number: sourceVariation.number,
                            })
                          : editText("usingReference")}
                      </span>
                    )}
                  </div>
                )}

              {/* Generating indicator */}
              {(status === "GENERATING" || status === "REVEALING") && (
                <div className="absolute inset-0 flex items-center justify-center z-10 animate-fade-in">
                  <LoadingSpinner
                    text={t("thumbnail.generatingLabel")}
                    colors={["#c084fc", "#f472b6", "#38bdf8"]}
                  />
                </div>
              )}

              {(status === "REVEALING" || status === "READY") && imageUrl && (
                <div className="absolute inset-0 flex flex-col justify-center space-y-4 animate-fade-in">
                  <div
                    className={`relative rounded-xl overflow-hidden border border-border transition-opacity duration-700 ${
                      status === "READY" ? "opacity-100" : "opacity-0"
                    }`}
                  >
                    <img
                      src={imageUrl}
                      alt={activeVariation?.prompt ?? prompt}
                      className="w-full h-full object-contain"
                    />
                    {status === "READY" && activeVariation && (
                      <div
                        data-testid="active-variation-label"
                        className="absolute left-2 top-2 flex gap-1"
                      >
                        <span className="rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                          {editText("variationLabel", {
                            number: activeVariation.number,
                          })}
                        </span>
                        {sourceVariation?.id === activeVariation.id && (
                          <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                            {editText("editing")}
                          </span>
                        )}
                        <span className="rounded-full bg-warning px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                          {editText("heldBadge")}
                        </span>
                      </div>
                    )}
                  </div>
                  {status === "READY" && (
                    <div className="flex flex-wrap justify-center gap-2 sm:gap-3">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          try {
                            const res = await fetch(imageUrl);
                            const blob = await res.blob();
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement("a");
                            a.href = url;
                            a.download = "thumbnail.png";
                            a.click();
                            URL.revokeObjectURL(url);
                            toast.success(t("common.toasts.downloadStarted"));
                          } catch {
                            toast.error(t("common.toasts.downloadFailed"));
                          }
                        }}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="7 10 12 15 17 10" />
                          <line x1="12" x2="12" y1="15" y2="3" />
                        </svg>
                        {t("common.actions.download")}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          navigator.clipboard.writeText(imageUrl);
                          toast.success(t("common.toasts.urlCopied"));
                        }}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                        </svg>
                        {t("common.actions.copyUrl")}
                      </Button>
                      {(activeVariation || savedAsset) && (
                        <Button
                          variant="secondary"
                          size="sm"
                          data-testid="canvas-send-to-video"
                          title={editText("sendToVideoTitle")}
                          onClick={() =>
                            activeVariation
                              ? sendVariationToVideo(activeVariation)
                              : savedAsset &&
                                openInVideo(assetAsVideoSource(savedAsset))
                          }
                        >
                          <Clapperboard
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          {editText("sendToVideo")}
                        </Button>
                      )}
                      {activeVariation &&
                        sourceVariation?.id !== activeVariation.id && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={editActiveVariation}
                          >
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              aria-hidden="true"
                            >
                              <path d="M12 20h9" />
                              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                            </svg>
                            {editText("editThisImage")}
                          </Button>
                        )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={startFresh}
                        title={editText("generateNewHint")}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                          <path d="M21 3v5h-5" />
                        </svg>
                        {t("common.actions.generateNew")}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {status === "FAILED" && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="text-center space-y-4 animate-fade-in">
                    <div className="rounded-xl border border-error/30 bg-error/5 p-8">
                      <p className="text-error font-medium">
                        {t("toolShared.generationFailed")}
                      </p>
                      <p className="text-sm text-text-muted mt-1">
                        {generationError
                          ? localizeError(generationError)
                          : t("common.status.unknownError")}
                      </p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        {!generationError?.includes("content filter") && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={handleGenerate}
                          >
                            {t("common.actions.tryAgain")}
                          </Button>
                        )}
                        {activeVariation && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              selectVariation(activeVariation.id, {
                                edit: false,
                              })
                            }
                          >
                            {editText("backToVariation", {
                              number: activeVariation.number,
                            })}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Variations Drawer */}
      <VariationsDrawer
        open={showVariations}
        onClose={() => setShowVariations(false)}
        variations={variations}
        activeId={activeVariationId}
        editingId={sourceVariation?.id ?? null}
        disabled={isProcessing}
        onSelect={(id) => {
          selectVariation(id);
          setShowVariations(false);
        }}
        onClear={() => setConfirmClear(true)}
        onSendToVideo={(id) => {
          setShowVariations(false);
          sendVariationToVideo(variations.find((v) => v.id === id) ?? null);
        }}
        text={editText}
      />

      {/* "Save asset" keeps only the chosen variation. */}
      <ActionConfirmDialog
        isOpen={confirmSave}
        onClose={() => setConfirmSave(false)}
        onConfirm={saveActiveVariation}
        isLoading={saving}
        title={editText("saveConfirmTitle", {
          number: activeVariation?.number ?? "",
        })}
        description={
          heldCount - 1 === 1
            ? editText("saveConfirmDescriptionOne")
            : editText("saveConfirmDescription", { count: heldCount - 1 })
        }
        confirmLabel={editText("saveConfirm")}
        cancelLabel={t("common.actions.cancel")}
        confirmVariant="primary"
      />

      {/* "Clear history" deletes the held session. */}
      <ActionConfirmDialog
        isOpen={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={clearHistory}
        isLoading={clearing}
        title={editText("clearHistoryTitle")}
        description={editText("clearHistoryDescription")}
        confirmLabel={editText("clearHistoryConfirm")}
        cancelLabel={t("common.actions.cancel")}
        confirmVariant="danger"
      />

      {/* Leaving with unsaved variations (in-app navigation; refresh/close
          use the browser's own prompt). */}
      <ActionConfirmDialog
        isOpen={leave.pendingHref !== null}
        onClose={() => {
          leave.cancelLeave();
          // Back to the action that keeps a variation.
          requestAnimationFrame(() => saveButtonRef.current?.focus());
        }}
        onConfirm={leave.confirmLeave}
        title={editText("leaveTitle")}
        description={
          heldCount === 0
            ? editText("leaveDescriptionGenerating")
            : heldCount === 1
              ? editText("leaveDescriptionOne")
              : editText("leaveDescription", { count: heldCount })
        }
        confirmLabel={editText("leaveAnyway")}
        cancelLabel={editText("leaveStay")}
        confirmVariant="danger"
      />

      <UpgradeModal
        isOpen={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
      />
    </>
  );
}
