"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, ImageOff, ImagePlus, X } from "lucide-react";
import {
  IMAGE_SOURCE_MAX_BYTES,
  IMAGE_SOURCE_MIME_TYPES,
} from "@creator-hub/shared-types";
import {
  isValidImageUrl,
  validateSourceFile,
} from "@/components/thumbnail/source-image-panel";
import type { VideoText } from "@/hooks/use-video-text";
import {
  videoSourcePreview,
  type VideoSourceAttachment,
} from "@/lib/video/video-source";

const MAX_MB = Math.round(IMAGE_SOURCE_MAX_BYTES / 1024 / 1024);

export interface VideoSourcePickerProps {
  /** Attached starting image, or null (text-to-video). */
  source: VideoSourceAttachment | null;
  /** Why the API couldn't use the attached image, if it couldn't. */
  sourceError?: string | null;
  /** The selected model only works with a starting image. */
  required?: boolean;
  disabled?: boolean;
  onAttach: (source: VideoSourceAttachment) => void;
  onRemove: () => void;
  /** Where "Back to thumbnails" goes for unsaved variations. */
  thumbnailsHref?: string;
  text: VideoText;
}

function describe(source: VideoSourceAttachment, text: VideoText): string {
  if (source.label) return source.label;
  switch (source.kind) {
    case "variation":
      return source.variationNumber
        ? text("fromVariation", { number: source.variationNumber })
        : text("fromVariationGeneric");
    case "asset":
      return text("fromAsset");
    case "upload":
      return text("fromUpload");
    case "url":
      return text("fromUrl");
  }
}

/**
 * Starting image of the video generator (image-to-video). Accepts an
 * upload, a URL, or an image sent from another tool ("Animate in video"
 * from the thumbnail generator) and shows where it came from.
 */
export function VideoSourcePicker({
  source,
  sourceError = null,
  required = false,
  disabled = false,
  onAttach,
  onRemove,
  thumbnailsHref = "/tools/thumbnail-generator",
  text,
}: VideoSourcePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [urlDraft, setUrlDraft] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const previewUrl = source ? videoSourcePreview(source) : null;
  // A different image (e.g. sent again from thumbnails) gets a new chance.
  useEffect(() => setPreviewFailed(false), [previewUrl]);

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
      if (typeof result === "string") {
        setPreviewFailed(false);
        onAttach({ kind: "upload", dataUri: result, label: file.name });
      }
    };
    reader.readAsDataURL(file);
  };

  const submitUrl = () => {
    const value = urlDraft.trim();
    if (!isValidImageUrl(value)) {
      toast.error(text("invalidUrl"));
      return;
    }
    setPreviewFailed(false);
    onAttach({ kind: "url", url: value });
    setUrlDraft("");
  };

  return (
    <section aria-labelledby="video-source-title" className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3
          id="video-source-title"
          className="text-sm font-medium text-text-muted"
        >
          {required ? text("startingImage") : text("startingImageOptional")}
        </h3>
        {source && (
          <button
            type="button"
            onClick={onRemove}
            disabled={disabled}
            className="text-xs text-text-dim underline-offset-2 hover:text-text hover:underline disabled:cursor-not-allowed disabled:opacity-50"
          >
            {text("chooseAnother")}
          </button>
        )}
      </div>

      {source ? (
        <div
          data-testid="video-source"
          data-kind={source.kind}
          data-invalid={sourceError ? "true" : undefined}
          className={`overflow-hidden rounded-lg border bg-surface-elevated ${
            sourceError ? "border-error/60" : "border-primary/50"
          }`}
        >
          <div className="relative bg-black/30">
            {previewFailed ? (
              <div className="flex h-40 flex-col items-center justify-center gap-1 text-xs text-text-dim">
                <ImageOff className="h-5 w-5" aria-hidden="true" />
                {text("previewUnavailable")}
              </div>
            ) : (
              <img
                src={previewUrl ?? undefined}
                alt={describe(source, text)}
                onError={() => setPreviewFailed(true)}
                className={`h-40 w-full object-contain ${sourceError ? "opacity-40" : ""}`}
              />
            )}
            <button
              type="button"
              onClick={onRemove}
              disabled={disabled}
              aria-label={text("chooseAnother")}
              className="absolute right-2 top-2 rounded-md bg-black/70 p-1.5 text-white transition-colors hover:bg-black/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-1.5 border-t border-border px-3 py-2">
            <p className="truncate text-xs font-medium text-text">
              {describe(source, text)}
            </p>
            {sourceError ? (
              <p
                role="alert"
                className="flex items-start gap-1.5 text-[11px] leading-snug text-error"
              >
                <AlertTriangle
                  className="mt-px h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  <span className="font-semibold">{text("sourceMissing")}</span>{" "}
                  {sourceError}
                </span>
              </p>
            ) : source.kind === "variation" ? (
              <p className="text-[11px] leading-snug text-text-dim">
                {text("unsavedVariationHint")}{" "}
                <Link
                  href={thumbnailsHref}
                  className="font-medium text-primary underline underline-offset-2"
                >
                  {text("backToThumbnails")}
                </Link>
              </p>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div
            role="button"
            tabIndex={disabled ? -1 : 0}
            aria-disabled={disabled || undefined}
            aria-describedby="video-source-hint"
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (!disabled) readFile(e.dataTransfer.files?.[0]);
            }}
            onClick={() => !disabled && inputRef.current?.click()}
            onKeyDown={(e) => {
              if (!disabled && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed p-5 text-center transition-all ${
              disabled
                ? "cursor-not-allowed border-border opacity-50"
                : dragOver
                  ? "cursor-pointer border-primary bg-primary/5"
                  : required
                    ? "cursor-pointer border-warning/60 hover:border-primary/50"
                    : "cursor-pointer border-border hover:border-primary/40 hover:bg-surface-elevated/50"
            }`}
          >
            <ImagePlus className="h-6 w-6 text-text-dim" aria-hidden="true" />
            <span className="text-xs font-medium text-text-muted">
              {text("startingImageHint")}
            </span>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept={IMAGE_SOURCE_MIME_TYPES.join(",")}
            className="hidden"
            data-testid="video-source-file"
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
              placeholder={text("orPasteUrl")}
              aria-label={text("orPasteUrl")}
              disabled={disabled}
              className="min-w-0 flex-1 rounded-lg border border-border bg-surface-elevated px-3 py-2 text-xs text-text placeholder:text-text-dim outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={disabled || !urlDraft.trim()}
              className="rounded-lg border border-border px-3 text-xs font-medium text-text-muted transition-colors hover:border-primary/50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {text("useUrl")}
            </button>
          </form>
          <p id="video-source-hint" className="sr-only">
            {text("startingImageHint")}
          </p>
        </div>
      )}
    </section>
  );
}
