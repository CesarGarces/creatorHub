"use client";

import { forwardRef } from "react";
import Link from "next/link";
import { CheckCircle2, Clock3, Loader2, Save } from "lucide-react";
import type { SavedHeldAsset } from "@creator-hub/shared-types";
import type { ThumbnailEditText } from "@/hooks/use-thumbnail-edit-text";
import type { Variation } from "@/lib/thumbnail/variation-tree";

export interface HoldStatusBarProps {
  /** Unsaved (held) variations in this session. */
  heldCount: number;
  /** Variation on the canvas: the one "Save asset" keeps. */
  activeVariation: Variation | null;
  /** Asset saved from this session, once saved. */
  savedAsset: SavedHeldAsset | null;
  /** A save request is in flight. */
  saving?: boolean;
  /** Blocks saving (e.g. while a generation runs). */
  disabled?: boolean;
  onSave: () => void;
  /** Start a new session editing the saved asset. */
  onEditSavedAsset: () => void;
  /** Where the assets library lives. */
  assetsHref?: string;
  text: ThumbnailEditText;
}

/**
 * Status of the temporary "hold": how many generated variations are still
 * unsaved (they are deleted when the user leaves) with the action that
 * keeps one — or, after saving, a confirmation with a link to the assets.
 */
export const HoldStatusBar = forwardRef<HTMLButtonElement, HoldStatusBarProps>(
  function HoldStatusBar(
    {
      heldCount,
      activeVariation,
      savedAsset,
      saving = false,
      disabled = false,
      onSave,
      onEditSavedAsset,
      assetsHref = "/assets",
      text,
    },
    saveButtonRef,
  ) {
    if (savedAsset && heldCount === 0) {
      return (
        <div
          role="status"
          data-testid="hold-status"
          data-state="saved"
          className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-secondary/40 bg-secondary/10 px-3 py-2 sm:px-4"
        >
          <span className="flex items-center gap-2 text-sm font-medium text-secondary">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {text("savedTitle")}
          </span>
          <span className="flex items-center gap-2">
            <button
              type="button"
              onClick={onEditSavedAsset}
              disabled={disabled}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface-elevated hover:text-text disabled:opacity-50"
            >
              {text("editSavedAsset")}
            </button>
            <Link
              href={assetsHref}
              className="rounded-lg border border-secondary/40 px-2.5 py-1.5 text-xs font-semibold text-secondary transition-colors hover:bg-secondary/10"
            >
              {text("viewAssets")}
            </Link>
          </span>
        </div>
      );
    }

    if (heldCount === 0) return null;

    return (
      <div
        role="status"
        data-testid="hold-status"
        data-state="held"
        className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 sm:px-4"
      >
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-warning">
            <Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {heldCount === 1
              ? text("holdCountOne")
              : text("holdCount", { count: heldCount })}
          </p>
          <p className="mt-0.5 text-xs text-text-muted">{text("holdHint")}</p>
        </div>
        <button
          ref={saveButtonRef}
          type="button"
          data-testid="save-asset"
          onClick={onSave}
          disabled={disabled || saving || !activeVariation}
          className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="h-4 w-4" aria-hidden="true" />
          )}
          {saving
            ? text("saving")
            : activeVariation
              ? text("saveAssetNumber", { number: activeVariation.number })
              : text("saveAsset")}
        </button>
      </div>
    );
  },
);
