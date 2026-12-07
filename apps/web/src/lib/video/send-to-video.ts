"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { navigateUnguarded } from "@/lib/navigation-guard";
import { useVideoStore } from "@/store/video.store";
import type { Variation } from "@/lib/thumbnail/variation-tree";
import type { SavedHeldAsset } from "@creator-hub/shared-types";
import type { VideoSourceAttachment } from "./video-source";

export const VIDEO_TOOL_HREF = "/tools/video-generator";

/** A thumbnail variation (on hold) as the video's starting image. */
export function variationAsVideoSource(
  variation: Pick<Variation, "imageId" | "url" | "number">,
): VideoSourceAttachment | null {
  if (!variation.imageId) return null;
  return {
    kind: "variation",
    heldImageId: variation.imageId,
    previewUrl: variation.url,
    variationNumber: variation.number,
    origin: "thumbnail-generator",
  };
}

/** A saved image asset as the video's starting image. */
export function assetAsVideoSource(
  asset: Pick<SavedHeldAsset, "id" | "url">,
): VideoSourceAttachment {
  return {
    kind: "asset",
    assetId: asset.id,
    previewUrl: asset.url,
    origin: "thumbnail-generator",
  };
}

/** A reference image (upload or URL) as the video's starting image. */
export function referenceAsVideoSource(reference: {
  kind: "upload" | "url";
  url: string;
}): VideoSourceAttachment {
  return reference.kind === "upload"
    ? { kind: "upload", dataUri: reference.url, origin: "thumbnail-generator" }
    : { kind: "url", url: reference.url, origin: "thumbnail-generator" };
}

/**
 * "Animate in video": attaches the image to the video generator (image-to-
 * video) and opens it. This navigation is the user's explicit choice, so
 * the leave guard of the page they come from doesn't ask: a thumbnail
 * session on hold stays as it is (they can come back and save it).
 */
export function useSendToVideo() {
  const router = useRouter();
  return useCallback(
    (source: VideoSourceAttachment) => {
      useVideoStore.getState().attachSource(source);
      navigateUnguarded(() => router.push(VIDEO_TOOL_HREF));
    },
    [router],
  );
}
