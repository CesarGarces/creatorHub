"use client";

import { useCallback } from "react";
import { useI18n } from "@/i18n/i18n-provider";
import {
  formatCopy,
  videoFallbackCopy,
  type CopyVars,
  type VideoCopyKey,
} from "@/lib/video/video-copy";

/**
 * Text for the image-to-video UI: catalog key `videoSource.<key>` when it
 * exists, otherwise the built-in text for the current locale.
 */
export function useVideoText() {
  const { tOptional, locale } = useI18n();
  return useCallback(
    (key: VideoCopyKey, vars?: CopyVars) =>
      formatCopy(
        tOptional(`videoSource.${key}`, videoFallbackCopy(locale, key)),
        vars,
      ),
    [tOptional, locale],
  );
}

export type VideoText = ReturnType<typeof useVideoText>;
