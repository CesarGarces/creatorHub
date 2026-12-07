"use client";

import { useCallback } from "react";
import { useI18n } from "@/i18n/i18n-provider";
import {
  fallbackCopy,
  formatCopy,
  type CopyVars,
  type ThumbnailEditCopyKey,
} from "@/lib/thumbnail/edit-copy";

/**
 * Text for the image-editing UI: catalog key `thumbnailEdit.<key>` when it
 * exists, otherwise the built-in text for the current locale.
 */
export function useThumbnailEditText() {
  const { tOptional, locale } = useI18n();
  return useCallback(
    (key: ThumbnailEditCopyKey, vars?: CopyVars) =>
      formatCopy(
        tOptional(`thumbnailEdit.${key}`, fallbackCopy(locale, key)),
        vars,
      ),
    [tOptional, locale],
  );
}

export type ThumbnailEditText = ReturnType<typeof useThumbnailEditText>;
