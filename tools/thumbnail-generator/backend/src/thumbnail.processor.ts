import { Processor, WorkerHost, OnWorkerEvent } from "@nestjs/bullmq";
import { Job } from "bullmq";
import { Inject } from "@nestjs/common";
import { AIEngineService, loadImageInput } from "@creator-hub/ai-engine";
import { CreditService } from "@creator-hub/billing";
import { StorageService } from "@creator-hub/storage";
import { prisma } from "@creator-hub/database";
import { Logger } from "@creator-hub/shared-utils";
import { getFriendlyError } from "@creator-hub/shared-utils";
import { PlatformUsageLogger } from "@creator-hub/analytics";
import {
  DomainEventPublisher,
  DOMAIN_EVENT_PUBLISHER,
} from "@creator-hub/domain-events";
import type {
  ImageEditMode,
  ImageSourceKind,
  ThumbnailCompletedEvent,
  ThumbnailFailedEvent,
} from "@creator-hub/shared-types";
import { splitStoragePath } from "./source-image";
import { HoldService, THUMBNAIL_TOOL_ID } from "./hold.service";

export interface ThumbnailJobData {
  userId: string;
  prompt: string;
  negativePrompt?: string;
  style?: string;
  provider?: string;
  providerId?: string;
  providerTier?: "FREE" | "PRO";
  model?: string;
  width: number;
  height: number;
  aspectRatio?: string;
  creditCost: number;
  /**
   * Generation session the result is held in. Jobs without it come from
   * clients that predate the hold and are saved as assets directly.
   */
  workflowId?: string;
  /** Image-to-image source (storage path or http URL). */
  source?: { kind: ImageSourceKind; ref: string };
  /** Held variation the result was edited from. */
  parentHeldId?: string | null;
  /** Saved asset the result was edited from. */
  parentAssetId?: string | null;
  /** @deprecated pre-hold jobs: the saved asset edited (= parentAssetId). */
  parentImageId?: string | null;
  strength?: number;
  editMode?: ImageEditMode | null;
  /** @deprecated jobs enqueued before `source` existed (data URI / URL). */
  imageUrl?: string;
}

export interface ThumbnailJobResult {
  userId: string;
  key: string;
  bucket: string;
  /** Held image id (or asset id for pre-hold jobs). */
  imageId: string;
  parentImageId?: string | null;
  workflowId?: string | null;
  /** True: `imageId` is a temporary held image, not yet an asset. */
  held?: boolean;
}

const THUMBNAIL_COMPLETED_CHANNEL = "thumbnail:completed";
const THUMBNAIL_FAILED_CHANNEL = "thumbnail:failed";

@Processor("thumbnail-generation")
export class ThumbnailProcessor extends WorkerHost {
  private logger = new Logger("ThumbnailProcessor");

  constructor(
    private aiEngine: AIEngineService,
    private creditService: CreditService,
    private storageService: StorageService,
    private usageLogger: PlatformUsageLogger,
    @Inject(DOMAIN_EVENT_PUBLISHER)
    private eventPublisher: DomainEventPublisher,
    private holdService: HoldService,
  ) {
    super();
  }

  async process(job: Job<ThumbnailJobData>): Promise<ThumbnailJobResult> {
    const {
      userId,
      prompt,
      negativePrompt,
      style,
      provider,
      providerId,
      providerTier,
      model,
      width,
      height,
      aspectRatio,
      creditCost,
      source,
      strength,
      editMode,
    } = job.data;

    this.logger.info(`Processing thumbnail job ${job.id}`, {
      userId,
      prompt: prompt.slice(0, 50),
      provider,
      model,
    });

    // Defense-in-depth: verify model is still active before making expensive AI call
    if (model && provider) {
      const modelMetadata = await prisma.modelMetadata.findUnique({
        where: {
          providerSlug_modelId: { providerSlug: provider, modelId: model },
        },
        select: { isActive: true },
      });
      if (modelMetadata && !modelMetadata.isActive) {
        throw new Error(
          `Model "${model}" has been deactivated. Please regenerate with a different model.`,
        );
      }
    }
    // Also verify provider is active
    if (provider) {
      const providerRecord = await prisma.provider.findUnique({
        where: { slug: provider },
        select: { isActive: true },
      });
      if (providerRecord && !providerRecord.isActive) {
        throw new Error(
          `Provider "${provider}" has been deactivated. Please regenerate with a different model.`,
        );
      }
    }

    // Image-to-image: load the source as a data URI so every provider can
    // use it (remote providers can't reach private/local storage URLs).
    const sourceImage = await this.resolveSourceImage(job.data);

    this.logger.info("Calling aiEngine.generateImage", {
      provider,
      model,
      imageToImage: !!sourceImage,
      sourceKind: source?.kind,
    });

    const fullPrompt = style ? `${prompt}, ${style}` : prompt;
    const startTime = Date.now();

    let result;
    try {
      result = await this.aiEngine.generateImage(fullPrompt, {
        provider: provider as any,
        model,
        negativePrompt,
        width,
        height,
        aspectRatio,
        userId,
        toolId: "thumbnail-generator",
        imageUrl: sourceImage,
        strength,
      });
    } catch (error) {
      const msg = (error as Error).message || "Unknown AI error";
      this.logger.error(`AI generation failed for job ${job.id}`, {
        error: msg,
        provider,
      });
      throw new Error(`AI provider error: ${msg}`);
    }

    const output = result.output as { type: string; url: string };
    if (!output?.url) {
      throw new Error("AI provider returned no image URL");
    }

    let buffer: Buffer;
    let ext = "png";
    let mimeType = "image/png";

    if (output.url.startsWith("data:image")) {
      const base64Data = output.url.split(",")[1];
      if (!base64Data) {
        throw new Error("Invalid base64 image data");
      }
      buffer = Buffer.from(base64Data, "base64");
    } else if (output.url.startsWith("http")) {
      const response = await fetch(output.url);
      if (!response.ok) {
        throw new Error(
          `Failed to fetch image from provider: ${response.status}`,
        );
      }
      const arrayBuffer = await response.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
      const contentType = response.headers.get("content-type") || "image/png";
      mimeType = contentType;
      ext = contentType.includes("jpeg") ? "jpg" : "png";
    } else {
      throw new Error(`Unsupported image URL format: ${output.url}`);
    }

    const workflowId = job.data.workflowId;
    const bucket = this.storageService.getDefaultBucket();
    // Held (temporary) until the user saves it; pre-hold jobs keep the
    // permanent key they were created for.
    const key = workflowId
      ? this.holdService.holdKey(userId, workflowId, ext)
      : `${userId}/${Date.now()}-thumbnail.${ext}`;

    let uploadResult;
    try {
      uploadResult = await this.storageService.uploadBuffer(
        bucket,
        key,
        buffer,
        mimeType,
      );
    } catch (error) {
      const msg = (error as Error).message || "Unknown storage error";
      this.logger.error(`R2 upload failed for job ${job.id}`, {
        error: msg,
        bucket,
        key,
      });
      throw new Error(`Storage upload failed: ${msg}`);
    }

    await this.creditService.deduct(
      userId,
      creditCost,
      "thumbnail-generator",
      `${sourceImage ? "Edited" : "Generated"} thumbnail: ${prompt.slice(0, 50)}...`,
    );

    const duration = Date.now() - startTime;
    const isProModel = providerTier === "PRO";
    const parentHeldId = job.data.parentHeldId ?? null;
    const parentAssetId =
      job.data.parentAssetId ?? job.data.parentImageId ?? null;
    const editMetadata = sourceImage
      ? {
          edit: {
            sourceKind: source?.kind ?? "upload",
            parentHeldId,
            parentAssetId,
            editMode: editMode ?? null,
            strength: strength ?? null,
          },
          ...(parentAssetId ? { parentAssetId } : {}),
        }
      : null;

    let imageId: string;
    if (workflowId) {
      // The hold: not an asset until "Save asset".
      const held = await this.holdService.create({
        userId,
        workflowId,
        parentId: parentHeldId,
        bucket: uploadResult.bucket,
        key: uploadResult.key,
        mimeType,
        prompt,
        negativePrompt,
        provider: result.provider,
        model: result.model,
        providerId,
        isProModel,
        width,
        height,
        credits: creditCost,
        metadata: editMetadata,
      });
      imageId = held.id;
    } else {
      imageId = await this.saveLegacyAsset(job.data, {
        provider: result.provider,
        model: result.model,
        bucket: uploadResult.bucket,
        key: uploadResult.key,
        isProModel,
        parentAssetId,
        metadata: editMetadata,
      });
    }

    this.logger.info(`Thumbnail job ${job.id} completed`, {
      imageId,
      held: !!workflowId,
      duration,
      bucket: uploadResult.bucket,
      key: uploadResult.key,
    });

    // Platform usage log
    await this.usageLogger.logUsage({
      userId,
      toolId: THUMBNAIL_TOOL_ID,
      modelId: model,
      providerSlug: provider,
      duration,
      success: true,
      credits: creditCost,
    });

    return {
      userId,
      key: uploadResult.key,
      bucket: uploadResult.bucket,
      imageId,
      parentImageId: workflowId ? parentHeldId : parentAssetId,
      workflowId: workflowId ?? null,
      held: !!workflowId,
    };
  }

  /** Jobs queued by clients without the hold: saved as an asset directly. */
  private async saveLegacyAsset(
    data: ThumbnailJobData,
    stored: {
      provider: string;
      model: string;
      bucket: string;
      key: string;
      isProModel: boolean;
      parentAssetId: string | null;
      metadata: Record<string, unknown> | null;
    },
  ): Promise<string> {
    // The parent may have been deleted while the job was queued.
    const parentImageId = stored.parentAssetId
      ? ((
          await prisma.generatedImage.findFirst({
            where: { id: stored.parentAssetId, userId: data.userId },
            select: { id: true },
          })
        )?.id ?? null)
      : null;
    const image = await prisma.generatedImage.create({
      data: {
        userId: data.userId,
        toolId: THUMBNAIL_TOOL_ID,
        providerId: data.providerId,
        prompt: data.prompt,
        negativePrompt: data.negativePrompt,
        provider: stored.provider,
        storageProvider: this.storageService.getProvider(),
        model: stored.model,
        width: data.width,
        height: data.height,
        url: `${stored.bucket}/${stored.key}`,
        credits: data.creditCost,
        isProModel: stored.isProModel,
        parentImageId,
        ...(stored.metadata && { metadata: stored.metadata as object }),
      },
    });
    return image.id;
  }

  /** Data URI of the job's source image, or undefined for text-to-image. */
  private async resolveSourceImage(
    data: ThumbnailJobData,
  ): Promise<string | undefined> {
    if (!data.source) return data.imageUrl || undefined; // legacy jobs

    try {
      let url = data.source.ref;
      if (!/^https?:\/\//i.test(url)) {
        const path = splitStoragePath(url);
        if (!path) throw new Error("invalid storage path");
        url = await this.storageService.getPresignedDownloadUrl(
          path.bucket,
          path.key,
          600,
        );
      }
      return (await loadImageInput(url)).dataUri;
    } catch (error) {
      this.logger.error("Could not load source image", {
        error: (error as Error).message,
        kind: data.source.kind,
      });
      throw new Error(
        data.source.kind === "variation"
          ? "Source image error: the selected variation could not be loaded. Pick it again or generate a new image."
          : "Source image error: the reference image could not be loaded. Please upload it again.",
      );
    }
  }

  @OnWorkerEvent("completed")
  async onCompleted(job: Job, result: ThumbnailJobResult) {
    this.logger.info(`Thumbnail job ${job.id} finished, publishing event`, {
      userId: result.userId,
    });

    const event: ThumbnailCompletedEvent = {
      userId: result.userId,
      key: result.key,
      bucket: result.bucket,
      imageId: result.imageId,
      jobId: job.id,
      parentImageId: result.parentImageId ?? null,
      workflowId: result.workflowId ?? null,
      held: result.held ?? false,
    };

    await this.eventPublisher.publish(THUMBNAIL_COMPLETED_CHANNEL, event);
  }

  @OnWorkerEvent("failed")
  async onFailed(job: Job, error: Error) {
    const rawMsg = error?.message || "Unknown error";
    let cleanMessage = rawMsg;
    try {
      const parsed = JSON.parse(rawMsg);
      if (parsed?.error?.message) {
        cleanMessage = parsed.error.message;
      } else if (parsed?.message) {
        cleanMessage = parsed.message;
      }
    } catch {
      // not JSON, use as-is
    }

    this.logger.error(`Thumbnail job ${job.id} failed`, {
      error: cleanMessage,
    });

    const userId = job.data?.userId;
    if (userId) {
      const friendlyMessage = getFriendlyError(cleanMessage);
      const event: ThumbnailFailedEvent = {
        userId,
        error: friendlyMessage,
        rawError: cleanMessage,
        jobId: job.id,
      };
      await this.eventPublisher.publish(THUMBNAIL_FAILED_CHANNEL, event);

      // Platform usage log
      await this.usageLogger.logUsage({
        userId,
        toolId: "thumbnail-generator",
        modelId: job.data?.model,
        providerSlug: job.data?.provider,
        success: false,
        credits: 0,
        error: friendlyMessage,
      });
    }
  }
}
