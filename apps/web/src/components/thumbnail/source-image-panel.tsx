"use client";

import { useRef, useState } from "react";
import { Clapperboard } from "lucide-react";
import { toast } from "sonner";
import {
  IMAGE_EDIT_STRENGTH,
  IMAGE_SOURCE_MAX_BYTES,
  IMAGE_SOURCE_MIME_TYPES,
  type ImageEditMode,
} from "@creator-hub/shared-types";
import { useI18n } from "@/i18n/i18n-provider";
import type { ThumbnailEditText } from "@/hooks/use-thumbnail-edit-text";
import type { EditSource } from "@/store/generation.store";
import type { Variation } from "@/lib/thumbnail/variation-tree";

const MAX_MB = Math.round(IMAGE_SOURCE_MAX_BYTES / 1024 / 1024);

/** Client-side check mirroring the API's limits (fails fast, no upload). */
export function validateSourceFile(
  file: Pick<File, "type" | "size">,
): "fileInvalid" | "fileTooLarge" | null {
  if (!(IMAGE_SOURCE_MIME_TYPES as readonly string[]).includes(file.type)) {
    return "fileInvalid";
  }
  if (file.size > IMAGE_SOURCE_MAX_BYTES) return "fileTooLarge";
  return null;
}

export function isValidImageUrl(value: string): boolean {
  try {
    return new URL(value.trim()).protocol === "https:";
  } catch {
    return false;
  }
}

export interface SourceImagePanelProps {
  editSource: EditSource | null;
  /** The variation being edited (when the source is a variation). */
  sourceVariation: Variation | null;
  /** Chain from the oldest ancestor down to the source variation. */
  lineage: Variation[];
  /** Variation on the canvas, offered as a one-click source. */
  activeVariation: Variation | null;
  /** How the selected model uses the source (null: it can't). */
  editMode: ImageEditMode | null;
  showStrength: boolean;
  strength: number;
  onStrengthChange: (value: number) => void;
  onReference: (url: string, kind: "upload" | "url") => void;
  onRemove: () => void;
  onEditActive: () => void;
  onSelectVariation: (id: string) => void;
  /** "Animate in video": use the source image as a video's starting image. */
  onSendToVideo?: () => void;
  disabled?: boolean;
  text: ThumbnailEditText;
}

export function SourceImagePanel({
  editSource,
  sourceVariation,
  lineage,
  activeVariation,
  editMode,
  showStrength,
  strength,
  onStrengthChange,
  onReference,
  onRemove,
  onEditActive,
  onSelectVariation,
  onSendToVideo,
  disabled = false,
  text,
}: SourceImagePanelProps) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [urlDraft, setUrlDraft] = useState("");

  const readFile = (file: File | undefined) => {
    if (!file) return;
    const problem = validateSourceFile(file);
    if (problem) {
      toast.error(text(problem, { max: MAX_MB }));
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const result = ev.target?.result;
      if (typeof result === "string") onReference(result, "upload");
    };
    reader.readAsDataURL(file);
  };

  const submitUrl = () => {
    const value = urlDraft.trim();
    if (!isValidImageUrl(value)) {
      toast.error(text("invalidUrl"));
      return;
    }
    onReference(value, "url");
    setUrlDraft("");
  };

  const previewUrl =
    editSource?.kind === "variation"
      ? (sourceVariation?.url ?? null)
      : (editSource?.url ?? null);

  const caption =
    editSource?.kind === "variation" && sourceVariation
      ? text("editingVariation", { number: sourceVariation.number })
      : editSource?.kind === "asset"
        ? text("editingAsset")
        : editSource?.kind === "url"
          ? text("usingReferenceUrl")
          : editSource
            ? text("usingReference")
            : null;

  const canEditActive =
    !!activeVariation &&
    !(
      editSource?.kind === "variation" &&
      editSource.variationId === activeVariation.id
    );

  return (
    <section aria-labelledby="thumbnail-source-title" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3
          id="thumbnail-source-title"
          className="block text-sm font-medium text-text-muted"
        >
          {editSource?.kind === "variation" || editSource?.kind === "asset"
            ? text("sourceTitle")
            : t("toolShared.referenceImage")}
        </h3>
        {editSource && (
          <button
            type="button"
            onClick={onRemove}
            disabled={disabled}
            className="text-xs text-text-dim underline-offset-2 hover:text-text hover:underline disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {text("removeSource")}
          </button>
        )}
      </div>

      {previewUrl ? (
        <div className="space-y-2">
          <div className="relative group">
            <img
              src={previewUrl}
              alt={caption ?? t("toolShared.referenceAlt")}
              className="w-full h-40 object-cover rounded-lg border border-primary/60 ring-2 ring-primary/20"
            />
            <span className="absolute bottom-2 left-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
              {caption}
            </span>
            <button
              type="button"
              onClick={onRemove}
              disabled={disabled}
              aria-label={t("toolShared.removeImage")}
              className="absolute top-2 right-2 p-1.5 pointer-coarse:p-2.5 rounded-full bg-error-solid/80 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 transition-opacity cursor-pointer disabled:cursor-not-allowed"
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
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          {lineage.length > 1 && (
            <nav aria-label={text("lineage")}>
              <ol className="flex flex-wrap items-center gap-1 text-[11px] text-text-dim">
                {lineage.map((v, i) => {
                  const isLast = i === lineage.length - 1;
                  return (
                    <li key={v.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={disabled || isLast}
                        aria-current={isLast ? "step" : undefined}
                        onClick={() => onSelectVariation(v.id)}
                        className={`rounded px-1.5 py-0.5 tabular-nums transition-colors ${
                          isLast
                            ? "bg-primary/15 font-semibold text-primary"
                            : "hover:bg-surface-elevated hover:text-text cursor-pointer"
                        }`}
                      >
                        #{v.number}
                      </button>
                      {!isLast && <span aria-hidden="true">→</span>}
                    </li>
                  );
                })}
              </ol>
            </nav>
          )}

          {onSendToVideo && (
            <button
              type="button"
              onClick={onSendToVideo}
              disabled={disabled}
              title={text("sendToVideoTitle")}
              data-testid="source-send-to-video"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-text-muted transition-colors hover:border-primary/50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
              {text("sendToVideo")}
            </button>
          )}

          {editMode && (
            <p className="text-[11px] leading-snug text-text-dim">
              {editMode === "img2img"
                ? text("img2imgHint")
                : text("instructionHint")}
            </p>
          )}

          {showStrength && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="thumbnail-edit-strength"
                  className="font-medium text-text-muted"
                >
                  {text("strength")}
                </label>
                <span className="tabular-nums text-text-dim">
                  {Math.round(strength * 100)}%
                </span>
              </div>
              <input
                id="thumbnail-edit-strength"
                type="range"
                min={IMAGE_EDIT_STRENGTH.min}
                max={IMAGE_EDIT_STRENGTH.max}
                step={IMAGE_EDIT_STRENGTH.step}
                value={strength}
                disabled={disabled}
                onChange={(e) => onStrengthChange(Number(e.target.value))}
                aria-describedby="thumbnail-edit-strength-hint"
                className="w-full accent-primary disabled:opacity-50"
              />
              <p
                id="thumbnail-edit-strength-hint"
                className="text-[11px] text-text-dim"
              >
                {text("strengthHint")}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div
            role="button"
            tabIndex={disabled ? -1 : 0}
            aria-disabled={disabled || undefined}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!disabled) readFile(e.dataTransfer.files?.[0]);
            }}
            onClick={() => !disabled && inputRef.current?.click()}
            onKeyDown={(e) => {
              if (!disabled && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            className={`flex flex-col items-center justify-center gap-2 h-32 rounded-lg border-2 border-dashed border-border bg-surface-elevated/50 transition-all ${
              disabled
                ? "opacity-50 cursor-not-allowed"
                : "hover:border-primary/50 cursor-pointer"
            }`}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="text-text-dim"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
            </svg>
            <span className="text-xs text-text-dim">
              {t("toolShared.dropImage")}
            </span>
            <span className="text-[11px] text-text-dim px-3 text-center">
              {t("toolShared.imageToImageHint")}
            </span>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept={IMAGE_SOURCE_MIME_TYPES.join(",")}
            className="hidden"
            onChange={(e) => {
              readFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              submitUrl();
            }}
          >
            <input
              type="url"
              inputMode="url"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              placeholder={text("orUseUrl")}
              aria-label={text("orUseUrl")}
              disabled={disabled}
              className="min-w-0 flex-1 rounded-lg border border-border bg-surface-elevated px-3 py-2 text-xs text-text placeholder:text-text-dim outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={disabled || !urlDraft.trim()}
              className="rounded-lg border border-border px-3 text-xs font-medium text-text-muted transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {text("useUrl")}
            </button>
          </form>

          {!canEditActive && (
            <p className="text-[11px] text-text-dim">{text("sourceHint")}</p>
          )}
        </div>
      )}

      {canEditActive && (
        <button
          type="button"
          onClick={onEditActive}
          disabled={disabled}
          className="flex w-full items-center gap-2 rounded-lg border border-border bg-surface-elevated px-2 py-1.5 text-left text-xs text-text-muted transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-50"
        >
          <img
            src={activeVariation!.url}
            alt=""
            className="h-8 w-12 flex-shrink-0 rounded object-cover"
          />
          <span className="truncate">
            {text("editThisImage")} · #{activeVariation!.number}
          </span>
        </button>
      )}
    </section>
  );
}
