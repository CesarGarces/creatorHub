import type { VideoSourceRequest } from "@creator-hub/shared-types";

/** Tool that sent the image (shown to the user, with a way back). */
export type VideoSourceOrigin = "thumbnail-generator";

interface AttachmentBase {
  /** Short description for the UI (e.g. "Variación #4"). */
  label?: string;
  /** Variation number in the thumbnail session, when it came from there. */
  variationNumber?: number;
  origin?: VideoSourceOrigin;
}

/**
 * The starting image of an image-to-video generation, as the video tool
 * holds it. Only ids/URLs travel to the API (`toVideoSourceRequest`); the
 * preview is for display.
 */
export type VideoSourceAttachment =
  | (AttachmentBase & {
      /** A thumbnail variation still on hold (not saved as an asset). */
      kind: "variation";
      heldImageId: string;
      previewUrl: string;
    })
  | (AttachmentBase & {
      /** A saved image asset. */
      kind: "asset";
      assetId: string;
      previewUrl: string;
    })
  | (AttachmentBase & {
      /** Uploaded from the device (base64 data URI). */
      kind: "upload";
      dataUri: string;
    })
  | (AttachmentBase & {
      /** A public https image URL. */
      kind: "url";
      url: string;
    });

/** What the video API expects for this attachment. */
export function toVideoSourceRequest(
  source: VideoSourceAttachment,
): VideoSourceRequest {
  switch (source.kind) {
    case "variation":
      return { kind: "variation", heldImageId: source.heldImageId };
    case "asset":
      return { kind: "asset", assetId: source.assetId };
    case "upload":
      return { kind: "upload", dataUri: source.dataUri };
    case "url":
      return { kind: "url", url: source.url };
  }
}

/** Image to show for the attachment. */
export function videoSourcePreview(source: VideoSourceAttachment): string {
  switch (source.kind) {
    case "variation":
    case "asset":
      return source.previewUrl;
    case "upload":
      return source.dataUri;
    case "url":
      return source.url;
  }
}

/** Same image (e.g. sending the same variation twice). */
export function sameVideoSource(
  a: VideoSourceAttachment | null,
  b: VideoSourceAttachment | null,
): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  return (
    JSON.stringify(toVideoSourceRequest(a)) ===
    JSON.stringify(toVideoSourceRequest(b))
  );
}

/**
 * Whether an API error means the attached image itself is unusable (gone,
 * invalid, too large…), as opposed to the model or the generation.
 */
export function isVideoSourceError(error: unknown): boolean {
  const message = (error as { message?: string } | null)?.message ?? "";
  const status = (error as { status?: number } | null)?.status;
  return (
    /no longer available|no longer in your assets|could not be read|reference image|starting image could not|can't be used as the starting image|must be a png|too large|not a valid base64|publicly reachable|must use https|could not be downloaded/i.test(
      message,
    ) ||
    (status === 404 && /image|variation/i.test(message))
  );
}

/** Whether an API error means the model can't take (or needs) an image. */
export function isVideoModelCapabilityError(error: unknown): boolean {
  const message = (error as { message?: string } | null)?.message ?? "";
  return /can't start from an image|image-to-video|needs a starting image/i.test(
    message,
  );
}
