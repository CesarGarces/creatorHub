"use client";

import { useMemo } from "react";
import { Clapperboard } from "lucide-react";
import { useI18n } from "@/i18n/i18n-provider";
import type { ThumbnailEditText } from "@/hooks/use-thumbnail-edit-text";
import {
  buildVariationRows,
  type Variation,
} from "@/lib/thumbnail/variation-tree";

/** Deeper edits are still indented, but only up to this many levels. */
const MAX_INDENT_LEVELS = 4;

export interface VariationsDrawerProps {
  open: boolean;
  onClose: () => void;
  variations: Variation[];
  /** Variation on the canvas. */
  activeId: string | null;
  /** Variation the next generation edits. */
  editingId: string | null;
  /** Selecting is blocked while a generation runs. */
  disabled?: boolean;
  onSelect: (id: string) => void;
  onClear: () => void;
  /** "Animate in video": use this variation as a video's starting image. */
  onSendToVideo?: (id: string) => void;
  text: ThumbnailEditText;
}

export function VariationsDrawer({
  open,
  onClose,
  variations,
  activeId,
  editingId,
  disabled = false,
  onSelect,
  onClear,
  onSendToVideo,
  text,
}: VariationsDrawerProps) {
  const { t } = useI18n();
  const rows = useMemo(() => buildVariationRows(variations), [variations]);
  const numberById = useMemo(
    () => new Map(variations.map((v) => [v.id, v.number])),
    [variations],
  );

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-[99998] bg-black/60 transition-opacity duration-300"
          onClick={onClose}
        />
      )}
      <div
        role="dialog"
        aria-modal={open || undefined}
        aria-hidden={!open || undefined}
        aria-labelledby="thumbnail-variations-title"
        className={`fixed inset-y-0 right-0 w-[85vw] max-w-sm bg-surface border-l border-border shadow-2xl z-[99999] duration-300 ease-out ${
          open
            ? "translate-x-0 visible transition-transform"
            : "translate-x-full invisible transition-[transform,visibility]"
        } pb-[env(safe-area-inset-bottom)]`}
      >
        <div className="flex flex-col h-full">
          <div className="flex items-center justify-between flex-shrink-0 px-5 pt-5 pb-4 sm:px-6 sm:pt-6 border-b border-border">
            <div className="min-w-0">
              <h2
                id="thumbnail-variations-title"
                className="text-lg font-semibold text-text"
              >
                {t("toolShared.variations")}
              </h2>
              {variations.length > 0 && (
                <>
                  <p className="mt-0.5 text-[11px] leading-snug text-text-dim">
                    {text("variationsHint")}
                  </p>
                  <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning">
                    {text("drawerHoldNotice")}
                  </p>
                </>
              )}
            </div>
            <button
              onClick={onClose}
              aria-label={t("common.actions.close")}
              className="flex items-center justify-center rounded-md p-1 pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:-mr-2 opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-text-muted"
                aria-hidden="true"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-4 min-h-0">
            {rows.length > 0 ? (
              <ul className="space-y-3" role="list">
                {rows.map(({ variation: v, depth, orphan }) => {
                  const isActive = v.id === activeId;
                  const isEditing = v.id === editingId;
                  const indent = Math.min(depth, MAX_INDENT_LEVELS);
                  const parentNumber = v.parentId
                    ? numberById.get(v.parentId)
                    : undefined;
                  return (
                    <li
                      key={v.id}
                      style={{ paddingLeft: indent * 14 }}
                      className="group/variation relative"
                    >
                      {depth > 0 && (
                        <span
                          aria-hidden="true"
                          className="absolute top-0 bottom-0 border-l border-border"
                          style={{ left: indent * 14 - 8 }}
                        />
                      )}
                      <button
                        type="button"
                        disabled={disabled}
                        aria-pressed={isActive}
                        aria-current={isActive ? "true" : undefined}
                        aria-label={text("variationLabel", {
                          number: v.number,
                        })}
                        onClick={() => onSelect(v.id)}
                        className={`block w-full overflow-hidden rounded-lg border text-left transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
                          isActive
                            ? "border-primary ring-2 ring-primary/30"
                            : isEditing
                              ? "border-primary/60"
                              : "border-border hover:border-primary/40 cursor-pointer"
                        }`}
                      >
                        <div
                          className="relative bg-bg"
                          style={{ aspectRatio: `${v.width} / ${v.height}` }}
                        >
                          <img
                            src={v.url}
                            alt={t("toolShared.variationAlt", {
                              number: v.number,
                            })}
                            className="h-full w-full object-contain"
                            loading="lazy"
                          />
                          <div className="absolute left-1.5 top-1.5 flex flex-wrap gap-1">
                            <span className="rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                              #{v.number}
                            </span>
                            {isActive && (
                              <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                                {text("active")}
                              </span>
                            )}
                            {isEditing && (
                              <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                                {text("editing")}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="space-y-0.5 px-2 py-1.5">
                          {(parentNumber !== undefined ||
                            v.sourceKind === "upload" ||
                            v.sourceKind === "url" ||
                            v.sourceKind === "asset" ||
                            orphan) && (
                            <p className="text-[10px] font-medium text-text-dim">
                              {parentNumber !== undefined
                                ? text("fromParent", { number: parentNumber })
                                : v.sourceKind === "asset"
                                  ? text("fromAsset")
                                  : v.sourceKind === "upload" ||
                                      v.sourceKind === "url"
                                    ? text("fromReference")
                                    : "↳"}
                            </p>
                          )}
                          <p className="line-clamp-2 text-[11px] leading-snug text-text-muted">
                            {v.prompt}
                          </p>
                        </div>
                      </button>
                      {onSendToVideo && (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onSendToVideo(v.id)}
                          title={text("sendToVideoTitle")}
                          aria-label={`${text("sendToVideo")} · #${v.number}`}
                          data-testid="variation-send-to-video"
                          className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-1 text-[10px] font-semibold text-white opacity-90 transition-opacity hover:bg-black/90 focus-visible:opacity-100 disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:opacity-100"
                        >
                          <Clapperboard
                            className="h-3 w-3"
                            aria-hidden="true"
                          />
                          {text("sendToVideo")}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="text-center py-8 text-xs text-text-dim">
                {t("toolShared.variationsEmpty")}
              </div>
            )}
          </div>

          {variations.length > 0 && (
            <div className="flex-shrink-0 border-t border-border px-6 py-3">
              <button
                type="button"
                onClick={onClear}
                disabled={disabled}
                className="text-xs text-text-dim underline-offset-2 hover:text-error hover:underline disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {text("clearHistory")}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
