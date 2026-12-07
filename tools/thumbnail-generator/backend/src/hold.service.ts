import { Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { StorageService } from "@creator-hub/storage";
import { prisma, type HeldImage } from "@creator-hub/database";
import { Logger } from "@creator-hub/shared-utils";
import {
  HOLD_DEFAULT_TTL_HOURS,
  HOLD_STORAGE_PREFIX,
  type DiscardWorkflowResponse,
  type SaveHeldImageResponse,
} from "@creator-hub/shared-types";

export const THUMBNAIL_TOOL_ID = "thumbnail-generator";

/** What the worker records for a finished generation (before saving). */
export interface NewHeldImage {
  userId: string;
  workflowId: string;
  parentId: string | null;
  bucket: string;
  key: string;
  mimeType: string;
  prompt: string;
  negativePrompt?: string | null;
  provider: string;
  model: string;
  providerId?: string | null;
  isProModel: boolean;
  width: number;
  height: number;
  credits: number;
  metadata?: Record<string, unknown> | null;
}

interface StoredObject {
  id: string;
  bucket: string;
  key: string;
}

/** Seconds a presigned URL of a saved asset stays valid in the response. */
const SAVED_URL_TTL_SECONDS = 3600;
/** Rows removed per sweep batch. */
const SWEEP_BATCH = 200;
/** Batches per sweep run (bounded so one run never hogs the worker). */
const SWEEP_MAX_BATCHES = 25;

/**
 * The temporary "hold" of the thumbnail generator.
 *
 * Generated variations are staged as `HeldImage` rows + objects under
 * `holds/<userId>/<workflowId>/`. They are not assets: the assets library,
 * sharing and likes only read `GeneratedImage`. Saving one promotes it
 * (server-side copy to a permanent key + a `GeneratedImage`) and discards
 * the rest of its workflow. Leaving discards the workflow, and the sweeper
 * removes whatever was abandoned once it expires.
 */
@Injectable()
export class HoldService {
  private logger = new Logger("HoldService");

  constructor(private storage: StorageService) {}

  /** How long an abandoned held image lives (THUMBNAIL_HOLD_TTL_HOURS). */
  ttlMs(): number {
    const hours = Number(process.env.THUMBNAIL_HOLD_TTL_HOURS);
    const safe =
      Number.isFinite(hours) && hours > 0 ? hours : HOLD_DEFAULT_TTL_HOURS;
    return safe * 3_600_000;
  }

  /** Temporary key of a held image. */
  holdKey(userId: string, workflowId: string, ext: string): string {
    return `${HOLD_STORAGE_PREFIX}/${userId}/${workflowId}/${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`;
  }

  /** Permanent key of a saved asset (same layout as before holds existed). */
  assetKey(userId: string, ext: string): string {
    return `${userId}/${Date.now()}-thumbnail.${ext}`;
  }

  async create(input: NewHeldImage): Promise<HeldImage> {
    return prisma.heldImage.create({
      data: {
        userId: input.userId,
        toolId: THUMBNAIL_TOOL_ID,
        workflowId: input.workflowId,
        parentId: input.parentId,
        bucket: input.bucket,
        key: input.key,
        mimeType: input.mimeType,
        prompt: input.prompt,
        negativePrompt: input.negativePrompt ?? null,
        provider: input.provider,
        model: input.model,
        providerId: input.providerId ?? null,
        isProModel: input.isProModel,
        width: input.width,
        height: input.height,
        credits: input.credits,
        ...(input.metadata ? { metadata: input.metadata as object } : {}),
        expiresAt: new Date(Date.now() + this.ttlMs()),
      },
    });
  }

  /** A live (not expired) held image of the user, or null. */
  async findActive(userId: string, id: string): Promise<HeldImage | null> {
    return prisma.heldImage.findFirst({
      where: { id, userId, expiresAt: { gt: new Date() } },
    });
  }

  async countInWorkflow(userId: string, workflowId: string): Promise<number> {
    return prisma.heldImage.count({ where: { userId, workflowId } });
  }

  /**
   * "Save asset": promotes one held image to the assets library. By default
   * the rest of its workflow is discarded (only the chosen one is kept).
   */
  async save(
    userId: string,
    heldId: string,
    options: { discardOthers?: boolean } = {},
  ): Promise<SaveHeldImageResponse> {
    const discardOthers = options.discardOthers ?? true;
    const held = await this.findActive(userId, heldId);
    if (!held) {
      throw new NotFoundException(
        "This variation is no longer available (it expired or was discarded). Generate it again to save it.",
      );
    }

    const workflow = await prisma.heldImage.findMany({
      where: { userId, workflowId: held.workflowId },
      select: {
        id: true,
        bucket: true,
        key: true,
        parentId: true,
        prompt: true,
        model: true,
        createdAt: true,
      },
    });
    const others = workflow.filter((h) => h.id !== held.id);

    // The chain of edits that led to the chosen image (oldest first): kept
    // on the asset as provenance, since the held ancestors are discarded.
    const byId = new Map(workflow.map((h) => [h.id, h]));
    const lineage: Array<{ prompt: string; model: string; createdAt: string }> =
      [];
    const seen = new Set<string>();
    for (
      let node = byId.get(held.id);
      node && !seen.has(node.id);
      node = node.parentId ? byId.get(node.parentId) : undefined
    ) {
      seen.add(node.id);
      lineage.unshift({
        prompt: node.prompt,
        model: node.model,
        createdAt: node.createdAt.toISOString(),
      });
    }

    const metadata = (held.metadata ?? {}) as Record<string, unknown>;
    const parentAssetId =
      typeof metadata.parentAssetId === "string"
        ? metadata.parentAssetId
        : null;
    const parentAsset = parentAssetId
      ? await prisma.generatedImage.findFirst({
          where: { id: parentAssetId, userId },
          select: { id: true },
        })
      : null;

    const ext = held.key.split(".").pop() || "png";
    const destination = await this.storage.copy(
      held.bucket,
      held.key,
      this.assetKey(userId, ext),
    );

    let asset;
    try {
      [asset] = await prisma.$transaction([
        prisma.generatedImage.create({
          data: {
            userId,
            toolId: held.toolId,
            providerId: held.providerId,
            prompt: held.prompt,
            negativePrompt: held.negativePrompt,
            provider: held.provider,
            storageProvider: this.storage.getProvider(),
            model: held.model,
            width: held.width,
            height: held.height,
            url: `${destination.bucket}/${destination.key}`,
            credits: held.credits,
            isProModel: held.isProModel,
            parentImageId: parentAsset?.id ?? null,
            metadata: {
              ...metadata,
              hold: {
                workflowId: held.workflowId,
                heldImageId: held.id,
                savedAt: new Date().toISOString(),
              },
              lineage,
            },
          },
        }),
        discardOthers
          ? prisma.heldImage.deleteMany({
              where: { userId, workflowId: held.workflowId },
            })
          : prisma.heldImage.deleteMany({ where: { id: held.id, userId } }),
      ]);
    } catch (error) {
      // Don't leave an orphaned permanent copy behind.
      await this.deleteObjects([
        { id: "copy", bucket: destination.bucket, key: destination.key },
      ]);
      throw error;
    }

    if (discardOthers) {
      await this.deleteObjects(workflow);
      await this.purgeWorkflowPrefix(userId, held.workflowId);
    } else {
      await this.deleteObjects([held]);
    }

    this.logger.info("Held image saved as asset", {
      userId,
      heldId: held.id,
      assetId: asset.id,
      discarded: discardOthers ? others.length : 0,
    });

    return {
      asset: {
        id: asset.id,
        url: await this.storage.getPresignedDownloadUrl(
          destination.bucket,
          destination.key,
          SAVED_URL_TTL_SECONDS,
        ),
        prompt: asset.prompt,
        width: asset.width,
        height: asset.height,
      },
      discarded: discardOthers ? others.length : 0,
    };
  }

  /** Discards every held image of a workflow ("Leave anyway"). Idempotent. */
  async discardWorkflow(
    userId: string,
    workflowId: string,
  ): Promise<DiscardWorkflowResponse> {
    const items = await prisma.heldImage.findMany({
      where: { userId, workflowId },
      select: { id: true, bucket: true, key: true },
    });
    if (items.length > 0) {
      await prisma.heldImage.deleteMany({
        where: { userId, id: { in: items.map((i) => i.id) } },
      });
      await this.deleteObjects(items);
    }
    // Reference uploads and objects whose row was never written.
    await this.purgeWorkflowPrefix(userId, workflowId);
    if (items.length === 0) return { discarded: 0 };

    this.logger.info("Hold workflow discarded", {
      userId,
      workflowId,
      discarded: items.length,
    });
    return { discarded: items.length };
  }

  /** Removes expired (abandoned) held images. Returns how many. */
  async sweepExpired(now: Date = new Date()): Promise<number> {
    let removed = 0;
    for (let batch = 0; batch < SWEEP_MAX_BATCHES; batch++) {
      const items = await prisma.heldImage.findMany({
        where: { expiresAt: { lte: now } },
        select: {
          id: true,
          bucket: true,
          key: true,
          userId: true,
          workflowId: true,
        },
        take: SWEEP_BATCH,
        orderBy: { expiresAt: "asc" },
      });
      if (items.length === 0) break;
      await prisma.heldImage.deleteMany({
        where: { id: { in: items.map((i) => i.id) } },
      });
      await this.deleteObjects(items);
      removed += items.length;

      // Workflows left without any held image: drop their prefix too
      // (reference uploads).
      const workflows = new Map(
        items.map((i) => [`${i.userId}/${i.workflowId}`, i]),
      );
      for (const { userId, workflowId } of workflows.values()) {
        const remaining = await prisma.heldImage.count({
          where: { userId, workflowId },
        });
        if (remaining === 0) await this.purgeWorkflowPrefix(userId, workflowId);
      }
      if (items.length < SWEEP_BATCH) break;
    }
    if (removed > 0) {
      this.logger.info("Expired held images swept", { removed });
    }
    return removed;
  }

  /** Deletes every object under `holds/<userId>/<workflowId>/`. */
  private async purgeWorkflowPrefix(
    userId: string,
    workflowId: string,
  ): Promise<void> {
    const bucket = this.storage.getDefaultBucket();
    try {
      const objects = await this.storage.listObjects(
        `${HOLD_STORAGE_PREFIX}/${userId}/${workflowId}/`,
        bucket,
      );
      await this.deleteObjects(
        objects.map((o) => ({ id: o.key, bucket, key: o.key })),
      );
    } catch (error) {
      this.logger.warn("Could not purge a hold workflow prefix", {
        userId,
        workflowId,
        error: (error as Error).message,
      });
    }
  }

  /** Best-effort object deletion (rows are already gone; log failures). */
  private async deleteObjects(items: StoredObject[]): Promise<void> {
    const results = await Promise.allSettled(
      items.map((item) => this.storage.delete(item.key, item.bucket)),
    );
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed > 0) {
      this.logger.warn("Some held objects could not be deleted", {
        failed,
        total: items.length,
      });
    }
  }
}
