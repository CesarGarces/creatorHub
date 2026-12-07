"use client";

import { useState, useRef, useEffect, useMemo, useId } from "react";
import Link from "next/link";
import {
  ChevronDown,
  Check,
  Lightbulb,
  Loader2,
  SlidersHorizontal,
  Star,
} from "lucide-react";
import api from "@/lib/api";
import {
  applyModelSelections,
  dedupeModels,
  favoritesFirst,
} from "@/lib/model-preferences";
import { modelBadges, type ModelBadge } from "@/lib/model-tips";
import { useModelTips } from "@/hooks/use-model-tips";
import { useAuthStore } from "@/store/auth.store";
import { useCreditsStore } from "@/store/credits.store";
import { useModelPreferencesStore } from "@/store/model-preferences.store";
import { useI18n } from "@/i18n/i18n-provider";
import type {
  ImageModelCapabilities,
  VideoModelCapabilities,
} from "@creator-hub/shared-types";
import {
  getModelCapabilities,
  getVideoCapabilities,
  modelSupports,
  type RequiredModelCapability,
} from "@/lib/thumbnail/model-capabilities";
import { useThumbnailEditText } from "@/hooks/use-thumbnail-edit-text";

/** Settings → AI models, where users choose the models listed here. */
export const MODEL_SETTINGS_HREF = "/settings#models";

/** Badge colors: cost in green, quality in the brand color. */
export const MODEL_BADGE_CLASSES: Record<ModelBadge, string> = {
  lowestCost: "bg-secondary-light text-secondary",
  topQuality: "bg-primary-light text-primary",
};

// ─── Mode → TaskType mapping ───────────────────────────────────────────────
// A model appears in the dropdown only if its taskType matches one of the
// tool's modes (intersection logic).

const MODE_TO_TASKTYPE: Record<string, string> = {
  image: "image-generation",
  text: "text-generation",
  chat: "text-generation",
  video: "video-generation",
  translation: "text-generation",
};

export function mapModesToTaskTypes(modes: string[]): string[] {
  const taskTypes = new Set<string>();
  for (const mode of modes) {
    const taskType = MODE_TO_TASKTYPE[mode];
    if (taskType) taskTypes.add(taskType);
  }
  return Array.from(taskTypes);
}

// ─── Types ─────────────────────────────────────────────────────────────────

export interface ModelOption {
  id: string;
  providerSlug: string;
  modelId: string;
  displayName: string;
  taskType: string;
  tier: "free" | "pro";
  creditCost: number;
  isActive: boolean;
  supportsStreaming: boolean;
  supportsVision: boolean;
  description: string | null;
  tags: string[];
  /**
   * Image models: text-to-image vs. image-to-image / editing support.
   * Resolved on the client when an older API doesn't send it.
   */
  capabilities?: ImageModelCapabilities;
  /**
   * Video models: text-to-video vs. image-to-video support. Resolved on the
   * client when an older API doesn't send it.
   */
  videoCapabilities?: VideoModelCapabilities;
}

export interface ProviderSelectProps {
  /** Modes the current tool supports (e.g. ["image", "text"]) */
  toolModes: string[];
  /** Currently selected model ID */
  value: string;
  /** Called when user selects a model */
  onChange: (modelId: string, model: ModelOption) => void;
  /** Disable all interactions */
  disabled?: boolean;
  /** Custom label (default: localized "AI Model") */
  label?: string;
  /** Optional class on the root wrapper */
  className?: string;
  /**
   * Only list vision (multimodal) models — `ModelMetadata.supportsVision`.
   * For tools that send images to the model (e.g. the Video Clipper).
   */
  requireVision?: boolean;
  /** Message when no model matches (default: localized "no models"). */
  emptyMessage?: string;
  /**
   * The next request needs this capability (e.g. a source image is set, so
   * the model must support image-to-image). Models without it stay listed
   * but can't be picked, with the reason shown.
   */
  requiredCapability?: RequiredModelCapability;
  /** The models listed in the menu (after the user's preferences). */
  onModelsChange?: (models: ModelOption[]) => void;
}

// ─── Component ─────────────────────────────────────────────────────────────

export function ProviderSelect({
  toolModes,
  value,
  onChange,
  disabled = false,
  label,
  className,
  requireVision = false,
  emptyMessage,
  requiredCapability,
  onModelsChange,
}: ProviderSelectProps) {
  const editText = useThumbnailEditText();
  // Every active model for the tool's modes (one entry per modelId).
  const [catalog, setCatalog] = useState<ModelOption[]>([]);
  const { t, tOptional } = useI18n();
  const tips = useModelTips();
  const tipId = useId();
  // Accessible name of the model list ("" falls back to the default too).
  const listLabel = label || t("providerSelect.defaultLabel");
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const { plan } = useCreditsStore();

  // The user's models (Settings → AI models), shared by every menu.
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const selections = useModelPreferencesStore((s) => s.selections);
  const preferencesReady = useModelPreferencesStore(
    (s) => userId === null || (s.isHydrated && s.ownerId === userId),
  );
  const loadPreferences = useModelPreferencesStore((s) => s.load);

  useEffect(() => {
    void loadPreferences(userId);
  }, [loadPreferences, userId]);

  // Map tool modes → taskTypes for the API query
  const taskTypes = useMemo(() => mapModesToTaskTypes(toolModes), [toolModes]);
  const taskTypesQuery = taskTypes.join(",");

  // Fetch models filtered by taskType
  useEffect(() => {
    if (taskTypes.length === 0) {
      setCatalogLoading(false);
      return;
    }

    setCatalogLoading(true);
    api
      .get<ModelOption[]>("/ai/models", {
        params: { taskTypes: taskTypesQuery },
      })
      .then((data) => {
        const list = (Array.isArray(data) ? data : []).filter(
          (m) => !requireVision || m.supportsVision,
        );
        setCatalog(dedupeModels(list));
      })
      .catch(() => {
        setCatalog([]);
      })
      .finally(() => setCatalogLoading(false));
  }, [taskTypesQuery, requireVision]);

  const loading = catalogLoading || !preferencesReady;

  // Only the user's models — or all of a category when none of the chosen
  // ones fits this tool (see applyModelSelections).
  // …with the user's favorites first: the first one is the default pick.
  const favorites = useModelPreferencesStore((s) => s.favorites);
  const { models, fallback, favoriteIds } = useMemo(() => {
    const menu = applyModelSelections(catalog, selections);
    return { ...menu, ...favoritesFirst(menu.models, favorites) };
  }, [catalog, selections, favorites]);
  const hasFavoritesGroup =
    favoriteIds.size > 0 && favoriteIds.size < models.length;

  // Let the tool know which models it can switch to.
  const onModelsChangeRef = useRef(onModelsChange);
  onModelsChangeRef.current = onModelsChange;
  useEffect(() => {
    if (!catalogLoading && preferencesReady)
      onModelsChangeRef.current?.(models);
  }, [models, catalogLoading, preferencesReady]);

  // Which models stand out in this menu (lowest cost, top quality).
  const badges = useMemo(() => modelBadges(models), [models]);
  const showMenuTip = useMemo(() => {
    const kinds = new Set([...badges.values()].flat());
    return kinds.has("lowestCost") && kinds.has("topQuality");
  }, [badges]);

  // Auto-select the first model when the current value isn't listed (or is
  // empty) — also after the user takes the current model off their list.
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  useEffect(() => {
    if (loading) return;
    const { value: current, onChange: select } = latest.current;
    const first = models[0];
    if (first && !models.some((m) => m.modelId === current)) {
      select(first.modelId, first);
    }
  }, [loading, models]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const selectedModel = models.find((m) => m.modelId === value);

  const taskTypeLabel = (taskType: string) =>
    tOptional(`providerSelect.taskTypes.${taskType}`, taskType);

  const renderOption = (model: ModelOption) => {
    const isSelected = value === model.modelId;
    const isProDisabled = model.tier === "pro" && plan === "FREE";
    const isIncompatible =
      !!requiredCapability && !modelSupports(model, requiredCapability);
    const canEditImages =
      model.taskType === "image-generation" &&
      getModelCapabilities(model).imageToImage;
    const video =
      model.taskType === "video-generation"
        ? getVideoCapabilities(model)
        : null;
    const modelBadgeList = badges.get(model.modelId) ?? [];

    return (
      <button
        key={model.id}
        type="button"
        role="option"
        aria-selected={isSelected}
        disabled={disabled || isProDisabled || isIncompatible}
        aria-disabled={isIncompatible || undefined}
        data-incompatible={isIncompatible || undefined}
        title={
          isIncompatible
            ? requiredCapability === "imageToVideo"
              ? editText("videoModelIncompatible", {
                  model: model.displayName,
                })
              : editText("modelIncompatible", { model: model.displayName })
            : model.description || model.displayName
        }
        onClick={() => {
          if (isProDisabled || isIncompatible) return;
          onChange(model.modelId, model);
          setIsOpen(false);
        }}
        className={`flex w-full items-center justify-between px-3 py-2.5 text-sm text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-[48px] ${
          isSelected
            ? "bg-primary/10 text-primary"
            : "hover:bg-surface text-text"
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            {favoriteIds.has(model.modelId) && (
              <Star
                className="h-3.5 w-3.5 shrink-0 fill-current text-warning"
                aria-hidden="true"
              />
            )}
            <span className="font-medium truncate">{model.displayName}</span>
            {model.tier === "pro" && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-400">
                {t("providerSelect.pro")}
              </span>
            )}
            {isProDisabled && (
              <span className="text-[10px] text-text-dim whitespace-nowrap">
                {t("providerSelect.upgrade")}
              </span>
            )}
            {canEditImages && (
              <span
                data-model-capability="image-to-image"
                title={editText("capabilityEditTitle")}
                className="rounded bg-secondary-light px-1.5 py-0.5 text-[9px] font-semibold text-secondary whitespace-nowrap"
              >
                {editText("capabilityEdit")}
              </span>
            )}
            {video?.imageToVideo && (
              <span
                data-model-capability="image-to-video"
                title={editText("capabilityImageToVideoTitle")}
                className="rounded bg-secondary-light px-1.5 py-0.5 text-[9px] font-semibold text-secondary whitespace-nowrap"
              >
                {editText("capabilityImageToVideo")}
              </span>
            )}
            {video?.requiresImage && (
              <span
                data-model-capability="image-required"
                title={editText("capabilityImageRequiredTitle")}
                className="rounded bg-warning/15 px-1.5 py-0.5 text-[9px] font-semibold text-warning whitespace-nowrap"
              >
                {editText("capabilityImageRequired")}
              </span>
            )}
            {isIncompatible && (
              <span className="text-[10px] text-text-dim whitespace-nowrap">
                {requiredCapability === "imageToVideo"
                  ? editText("incompatibleVideoOption")
                  : editText("incompatibleOption")}
              </span>
            )}
            {modelBadgeList.map((badge) => (
              <span
                key={badge}
                data-model-badge={badge}
                className={`rounded px-1.5 py-0.5 text-[9px] font-semibold whitespace-nowrap ${MODEL_BADGE_CLASSES[badge]}`}
              >
                {tips.badge(badge)}
              </span>
            ))}
            <span className="rounded bg-surface-elevated px-1.5 py-0.5 text-[9px] font-medium text-text-dim">
              {taskTypeLabel(model.taskType)}
            </span>
          </div>
          <span
            data-model-tip
            className="mt-0.5 block line-clamp-2 text-[11px] font-normal leading-snug text-text-muted"
          >
            {tips.tip(model)}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0 ml-2">
          <span className="text-xs text-text-muted tabular-nums">
            {t("providerSelect.creditsShort", {
              count: model.creditCost,
            })}
          </span>
          {isSelected && <Check size={16} className="text-primary" />}
        </div>
      </button>
    );
  };

  const groupLabel =
    "px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-text-dim";

  return (
    <div className={`relative ${className ?? ""}`} ref={dropdownRef}>
      {loading ? (
        <div className="flex h-12 items-center gap-2 rounded-lg bg-surface-elevated px-3 animate-pulse">
          <Loader2 className="h-4 w-4 animate-spin text-text-dim" />
          <span className="text-sm text-text-dim">
            {t("providerSelect.loading")}
          </span>
        </div>
      ) : models.length === 0 ? (
        <p className="text-xs text-text-dim">
          {emptyMessage ?? t("providerSelect.empty")}
        </p>
      ) : (
        <>
          {/* Trigger */}
          <button
            type="button"
            onClick={() => !disabled && setIsOpen((v) => !v)}
            disabled={disabled}
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            className={`flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-[48px] ${
              isOpen
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-surface-elevated text-text hover:border-primary/50 hover:bg-primary/5"
            }`}
          >
            {/* Badges wrap under the name so it stays readable in narrow panels. */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 text-left">
              <span className="font-medium truncate max-w-full">
                {selectedModel?.displayName || t("providerSelect.selectModel")}
              </span>
              {selectedModel?.tier === "pro" && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-400">
                  {t("providerSelect.pro")}
                </span>
              )}
              {selectedModel && (
                <span className="rounded bg-surface-elevated px-1.5 py-0.5 text-[9px] font-medium text-text-dim">
                  {taskTypeLabel(selectedModel.taskType)}
                </span>
              )}
              {selectedModel?.taskType === "video-generation" &&
                getVideoCapabilities(selectedModel).imageToVideo && (
                  <span
                    title={editText("capabilityImageToVideoTitle")}
                    className="rounded bg-secondary-light px-1.5 py-0.5 text-[9px] font-semibold text-secondary"
                  >
                    {editText("capabilityImageToVideo")}
                  </span>
                )}
              {selectedModel?.taskType === "image-generation" &&
                getModelCapabilities(selectedModel).imageToImage && (
                  <span
                    title={editText("capabilityEditTitle")}
                    className="rounded bg-secondary-light px-1.5 py-0.5 text-[9px] font-semibold text-secondary"
                  >
                    {editText("capabilityEdit")}
                  </span>
                )}
            </div>
            <div className="flex items-center gap-2 flex-shrink-0 ml-2">
              {selectedModel && (
                <span className="text-xs text-text-muted tabular-nums">
                  {t("providerSelect.creditsShort", {
                    count: selectedModel.creditCost,
                  })}
                </span>
              )}
              <ChevronDown
                size={16}
                className={`transition-transform duration-200 text-text-dim ${isOpen ? "rotate-180" : ""}`}
              />
            </div>
          </button>

          {fallback.length > 0 && (
            <p className="mt-1 text-[11px] leading-snug text-text-dim">
              {t("providerSelect.fallbackHint")}{" "}
              <Link
                href={MODEL_SETTINGS_HREF}
                className="font-medium text-primary underline underline-offset-2 hover:text-primary-hover"
              >
                {t("providerSelect.editModels")}
              </Link>
            </p>
          )}

          {/* Dropdown */}
          {isOpen && (
            <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-border bg-surface-elevated shadow-xl animate-fade-in">
              {showMenuTip && (
                <p
                  id={tipId}
                  className="flex items-start gap-1.5 border-b border-border px-3 py-2 text-[11px] leading-snug text-text-muted"
                >
                  <Lightbulb
                    className="mt-px h-3.5 w-3.5 shrink-0 text-warning"
                    aria-hidden="true"
                  />
                  {t("providerSelect.menuTip")}
                </p>
              )}
              <div
                className="max-h-72 overflow-y-auto"
                role="listbox"
                aria-label={listLabel}
                aria-describedby={showMenuTip ? tipId : undefined}
              >
                {hasFavoritesGroup ? (
                  <>
                    <div role="group" aria-labelledby={`${tipId}-favorites`}>
                      <div id={`${tipId}-favorites`} className={groupLabel}>
                        {t("providerSelect.favorites")}
                      </div>
                      {models
                        .filter((m) => favoriteIds.has(m.modelId))
                        .map(renderOption)}
                    </div>
                    <div role="group" aria-labelledby={`${tipId}-others`}>
                      <div
                        id={`${tipId}-others`}
                        className={`${groupLabel} border-t border-border`}
                      >
                        {t("providerSelect.otherModels")}
                      </div>
                      {models
                        .filter((m) => !favoriteIds.has(m.modelId))
                        .map(renderOption)}
                    </div>
                  </>
                ) : (
                  models.map(renderOption)
                )}
              </div>
              <Link
                href={MODEL_SETTINGS_HREF}
                onClick={() => setIsOpen(false)}
                className="flex min-h-[44px] items-center gap-2 border-t border-border px-3 py-2.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface hover:text-primary"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                {t("providerSelect.manageModels")}
              </Link>
            </div>
          )}
        </>
      )}
    </div>
  );
}
