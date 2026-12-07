import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  InvalidSourceImageError,
  StorageService,
  decodeImageDataUri,
  extensionFor,
  fetchPublicImage,
  splitStoragePath,
  type SourceImagePayload,
} from "@creator-hub/storage";
import { prisma } from "@creator-hub/database";
import { Logger } from "@creator-hub/shared-utils";
import type { VideoSourceRequest } from "@creator-hub/shared-types";

/** Storage prefix of the job-owned copies of image-to-video sources. */
export const VIDEO_SOURCE_PREFIX = "video-sources";

/** What a video job carries about its starting image (never raw bytes). */
export interface VideoJobSource {
  kind: VideoSourceRequest["kind"];
  /** Job-owned copy (`bucket/key`), deleted when the job is done. */
  ref: string;
  /** Where it came from, kept on the generated video as provenance. */
  origin: { heldImageId?: string; assetId?: string };
}

const ID_PATTERN = /^[\w-]{1,64}$/;

/**
 * Parses an untrusted `source` body field. Returns null when absent and
 * throws a 400 when it is malformed.
 */
export function parseVideoSource(raw: unknown): VideoSourceRequest | null {
  if (raw === undefined || raw === null) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value !== "object" || typeof value.kind !== "string") {
    throw new BadRequestException("Invalid source image");
  }
  switch (value.kind) {
    case "variation":
      if (
        typeof value.heldImageId === "string" &&
        ID_PATTERN.test(value.heldImageId)
      ) {
        return { kind: "variation", heldImageId: value.heldImageId };
      }
      break;
    case "asset":
      if (typeof value.assetId === "string" && ID_PATTERN.test(value.assetId)) {
        return { kind: "asset", assetId: value.assetId };
      }
      break;
    case "upload":
      if (
        typeof value.dataUri === "string" &&
        value.dataUri.startsWith("data:")
      ) {
        return { kind: "upload", dataUri: value.dataUri };
      }
      break;
    case "url":
      if (typeof value.url === "string" && value.url.trim()) {
        return { kind: "url", url: value.url.trim() };
      }
      break;
  }
  throw new BadRequestException("Invalid source image");
}

/** Older clients sent the image as a plain `imageUrl` (data URI or URL). */
export function legacyImageUrlSource(
  imageUrl: unknown,
): VideoSourceRequest | null {
  if (typeof imageUrl !== "string" || !imageUrl.trim()) return null;
  const value = imageUrl.trim();
  return value.startsWith("data:")
    ? { kind: "upload", dataUri: value }
    : { kind: "url", url: value };
}

/**
 * Image-to-video sources. Whatever the user picked — a thumbnail variation
 * still on hold, a saved asset, an upload or a URL — is copied into a
 * job-owned object. The job then doesn't depend on the hold (which may be
 * discarded or saved meanwhile) nor on the asset (which may be deleted),
 * and the worker never fetches user URLs.
 */
@Injectable()
export class VideoSourceService {
  private logger = new Logger("VideoSourceService");

  constructor(private storage: StorageService) {}

  sourceKey(userId: string, ext: string): string {
    return `${VIDEO_SOURCE_PREFIX}/${userId}/${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`;
  }

  async materialize(
    userId: string,
    source: VideoSourceRequest,
  ): Promise<VideoJobSource> {
    switch (source.kind) {
      case "variation": {
        const held = await prisma.heldImage.findFirst({
          where: {
            id: source.heldImageId,
            userId,
            expiresAt: { gt: new Date() },
          },
          select: { id: true, bucket: true, key: true },
        });
        if (!held) {
          throw new NotFoundException(
            "The selected variation is no longer available (it expired or was discarded). Pick another image or generate it again.",
          );
        }
        const ref = await this.copyStored(userId, held.bucket, held.key);
        return { kind: "variation", ref, origin: { heldImageId: held.id } };
      }
      case "asset": {
        const asset = await prisma.generatedImage.findFirst({
          where: { id: source.assetId, userId },
          select: { id: true, url: true, type: true },
        });
        if (!asset?.url) {
          throw new NotFoundException(
            "The selected image is no longer in your assets. Pick another image.",
          );
        }
        if (asset.type === "VIDEO") {
          throw new BadRequestException(
            "A video can't be used as the starting image. Pick an image.",
          );
        }
        let ref: string;
        if (/^https?:\/\//i.test(asset.url)) {
          ref = await this.storeImage(
            userId,
            await this.guard(() => fetchPublicImage(asset.url)),
          );
        } else {
          const path = splitStoragePath(asset.url);
          if (!path) {
            throw new NotFoundException(
              "The selected image is no longer available. Pick another image.",
            );
          }
          ref = await this.copyStored(userId, path.bucket, path.key);
        }
        return { kind: "asset", ref, origin: { assetId: asset.id } };
      }
      case "upload": {
        const image = await this.guard(async () =>
          decodeImageDataUri(source.dataUri),
        );
        return {
          kind: "upload",
          ref: await this.storeImage(userId, image),
          origin: {},
        };
      }
      case "url": {
        const image = await this.guard(() => fetchPublicImage(source.url));
        return {
          kind: "url",
          ref: await this.storeImage(userId, image),
          origin: {},
        };
      }
    }
  }

  /** Deletes a job-owned source copy (best effort). */
  async cleanup(ref: string | undefined | null): Promise<void> {
    const path = ref ? splitStoragePath(ref) : null;
    if (!path || !path.key.startsWith(`${VIDEO_SOURCE_PREFIX}/`)) return;
    try {
      await this.storage.delete(path.key, path.bucket);
    } catch (error) {
      this.logger.warn("Could not delete a video source copy", {
        key: path.key,
        error: (error as Error).message,
      });
    }
  }

  private async copyStored(
    userId: string,
    bucket: string,
    key: string,
  ): Promise<string> {
    const ext = key.split(".").pop() || "png";
    try {
      const copy = await this.storage.copy(
        bucket,
        key,
        this.sourceKey(userId, ext),
      );
      return `${copy.bucket}/${copy.key}`;
    } catch (error) {
      this.logger.error("Could not copy the video source image", {
        error: (error as Error).message,
      });
      throw new NotFoundException(
        "The selected image could not be read. Pick another image or try again.",
      );
    }
  }

  private async storeImage(
    userId: string,
    image: SourceImagePayload,
  ): Promise<string> {
    const bucket = this.storage.getDefaultBucket();
    try {
      const uploaded = await this.storage.uploadBuffer(
        bucket,
        this.sourceKey(userId, extensionFor(image.mimeType)),
        image.buffer,
        image.mimeType,
      );
      return `${uploaded.bucket}/${uploaded.key}`;
    } catch (error) {
      this.logger.error("Could not store the video source image", {
        error: (error as Error).message,
      });
      throw new BadRequestException(
        "We couldn't store your image. Please try again.",
      );
    }
  }

  /** Turns image validation failures into 400s with their message. */
  private async guard<T>(load: () => Promise<T>): Promise<T> {
    try {
      return await load();
    } catch (error) {
      if (error instanceof InvalidSourceImageError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
