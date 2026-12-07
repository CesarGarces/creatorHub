import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import { CreditService } from "@creator-hub/billing";
import { StorageService } from "@creator-hub/storage";
import { AIEngineService, ProviderRegistry } from "@creator-hub/ai-engine";
import { prisma, resolveProviderSlug } from "@creator-hub/database";
import { Logger } from "@creator-hub/shared-utils";
import { getFriendlyError } from "@creator-hub/shared-utils";
import { Queue } from "bullmq";
import { InjectQueue } from "@nestjs/bullmq";
import { randomUUID } from "node:crypto";
import {
  HOLD_MAX_PER_WORKFLOW,
  HOLD_STORAGE_PREFIX,
  IMAGE_TO_IMAGE_UNSUPPORTED,
  isValidWorkflowId,
  type HeldImageResult,
  clampImageEditStrength,
  resolveImageModelCapabilities,
  type ImageModelCapabilities,
  type ImageSourceKind,
} from "@creator-hub/shared-types";
import { MarketingEventService } from "./use-cases/marketing-event.service";
import { HoldService } from "./hold.service";
import {
  InvalidSourceImageError,
  decodeImageDataUri,
  extensionFor,
  fetchPublicImage,
  isDataUri,
  type SourceImagePayload,
} from "./source-image";

export interface EnqueuedThumbnail {
  jobId: string;
  /** Generation session the result is held in (until "Save asset"). */
  workflowId: string;
  /** Variation the result will be linked to (image-to-image), if any. */
  parentImageId?: string | null;
  /** How the source image will be used, when editing. */
  editMode?: ImageModelCapabilities["editMode"];
}

/** Source image reference carried in the job (never raw bytes). */
export interface ThumbnailJobSource {
  kind: ImageSourceKind;
  /** Storage path (`bucket/key`) or, for legacy results, an http URL. */
  ref: string;
}

export interface GenerateThumbnailParams {
  userId: string;
  prompt: string;
  negativePrompt?: string;
  style?: string;
  provider?: string;
  width?: number;
  height?: number;
  aspectRatio?: string;
  /**
   * Generation session (client-generated). Results are held under it until
   * one is saved; generated server-side when missing.
   */
  workflowId?: string;
  /**
   * Image to edit (image-to-image): a held variation of the session, or a
   * saved asset. Held parents are linked to the result.
   */
  parentImageId?: string;
  /** Reference image: uploaded (data URI) or a public https URL. */
  sourceImageUrl?: string;
  /** @deprecated alias of `sourceImageUrl` (older clients). */
  imageUrl?: string;
  /** Denoising strength for img2img models (0.1–1). */
  strength?: number;
}

@Injectable()
export class ThumbnailService {
  private logger = new Logger("ThumbnailService");

  constructor(
    private aiEngine: AIEngineService,
    private creditService: CreditService,
    private storageService: StorageService,
    private marketingEventService: MarketingEventService,
    private providerRegistry: ProviderRegistry,
    @InjectQueue("thumbnail-generation") private thumbnailQueue: Queue,
    private holdService: HoldService,
  ) {}

  async generate(params: GenerateThumbnailParams): Promise<EnqueuedThumbnail> {
    const user = await prisma.user.findUnique({ where: { id: params.userId } });
    if (!user) {
      throw new NotFoundException("User not found");
    }

    const sourceImageUrl = (params.sourceImageUrl ?? params.imageUrl)?.trim();
    if (params.parentImageId && sourceImageUrl) {
      throw new BadRequestException(
        "Use either a variation or a reference image as the source, not both.",
      );
    }
    const wantsSource = !!(params.parentImageId || sourceImageUrl);

    if (
      params.workflowId !== undefined &&
      !isValidWorkflowId(params.workflowId)
    ) {
      throw new BadRequestException("Invalid workflow id");
    }
    const workflowId = params.workflowId ?? randomUUID();
    // Bound what one unsaved session can keep in temporary storage.
    if (
      params.workflowId &&
      (await this.holdService.countInWorkflow(params.userId, workflowId)) >=
        HOLD_MAX_PER_WORKFLOW
    ) {
      throw new BadRequestException(
        `This session already has ${HOLD_MAX_PER_WORKFLOW} unsaved variations. Save the one you want or start over to keep generating.`,
      );
    }

    const providerSlug = await this.selectProviderSlug(params.provider);

    const provider = await prisma.provider.findUnique({
      where: { slug: providerSlug },
    });

    if (!provider) {
      throw new NotFoundException("Selected provider is not available");
    }
    if (!provider.isActive) {
      throw new NotFoundException("Selected provider is not available");
    }

    // Verify the specific model is active (if a modelId was provided)
    const modelMetadata = params.provider
      ? await prisma.modelMetadata.findUnique({
          where: {
            providerSlug_modelId: { providerSlug, modelId: params.provider },
          },
          select: {
            isActive: true,
            displayName: true,
            taskType: true,
            supportsVision: true,
            tags: true,
            supportsImageToImage: true,
            supportsInpainting: true,
          },
        })
      : null;
    if (modelMetadata && !modelMetadata.isActive) {
      throw new BadRequestException(
        `Model "${modelMetadata.displayName}" is currently inactive. Please select a different model.`,
      );
    }

    // Free tier users cannot use paid providers
    if (user.plan === "FREE" && provider.tier === "PRO") {
      throw new ForbiddenException(
        "This provider is only available on paid plans. Please upgrade.",
      );
    }

    const creditCost = provider.costPerCredit;
    const totalCredits = user.currentCredits;
    if (totalCredits < creditCost) {
      throw new BadRequestException(
        "No credits available. Please upgrade your plan or purchase credits.",
      );
    }

    const selectedProvider = this.selectProviderName(user, provider.slug);
    const modelId = params.provider || provider.model;

    // Capabilities of the implementation that will actually run the job:
    // if the provider fell back, the fallback must be able to edit too.
    const capabilities = resolveImageModelCapabilities({
      providerSlug: selectedProvider,
      modelId,
      taskType: modelMetadata?.taskType ?? "image-generation",
      supportsVision: modelMetadata?.supportsVision,
      tags: modelMetadata?.tags,
      supportsImageToImage:
        selectedProvider === providerSlug
          ? modelMetadata?.supportsImageToImage
          : null,
      supportsInpainting: modelMetadata?.supportsInpainting,
    });

    if (wantsSource && !capabilities.imageToImage) {
      const name = modelMetadata?.displayName || modelId;
      throw new BadRequestException({
        statusCode: 400,
        error: "Bad Request",
        code: IMAGE_TO_IMAGE_UNSUPPORTED,
        message: `Model "${name}" does not support image-to-image editing. Choose a model that supports image editing or remove the source image.`,
      });
    }

    const source = wantsSource
      ? await this.resolveSource(params.userId, workflowId, {
          parentImageId: params.parentImageId,
          sourceImageUrl,
        })
      : null;

    const strength =
      source && capabilities.strength
        ? clampImageEditStrength(params.strength)
        : undefined;

    this.logger.info("Enqueuing thumbnail job", {
      userId: params.userId,
      model: params.provider,
      selectedProvider,
      providerSlug,
      sourceKind: source?.kind,
      parentImageId: params.parentImageId,
    });

    const job = await this.thumbnailQueue.add("generate", {
      userId: params.userId,
      prompt: params.prompt,
      negativePrompt: params.negativePrompt,
      style: params.style,
      provider: selectedProvider,
      providerId: provider.id,
      providerTier: provider.tier,
      model: params.provider, // Pass the original modelId (e.g. "black-forest-labs/FLUX.2-pro")
      creditCost,
      width: params.width || 1280,
      height: params.height || 720,
      aspectRatio: params.aspectRatio,
      workflowId,
      source: source ? { kind: source.kind, ref: source.ref } : undefined,
      parentHeldId: source?.parentHeldId ?? null,
      parentAssetId: source?.parentAssetId ?? null,
      strength,
      editMode: source ? capabilities.editMode : null,
    });

    this.logger.info(`Thumbnail job enqueued`, {
      jobId: job.id,
      userId: params.userId,
    });

    return {
      jobId: job.id!,
      workflowId,
      parentImageId: source?.parentHeldId ?? source?.parentAssetId ?? null,
      editMode: source ? capabilities.editMode : null,
    };
  }

  /**
   * Turns the requested source into a stable storage reference:
   *  - a variation is a held image of the user (its temporary object is
   *    reused and the result is linked to it) or a saved asset of theirs;
   *  - uploads / URLs are checked and copied once into the workflow's
   *    temporary prefix (discarded with the workflow).
   */
  private async resolveSource(
    userId: string,
    workflowId: string,
    input: { parentImageId?: string; sourceImageUrl?: string },
  ): Promise<
    ThumbnailJobSource & {
      parentHeldId?: string | null;
      parentAssetId?: string | null;
    }
  > {
    if (input.parentImageId) {
      const held = await this.holdService.findActive(
        userId,
        input.parentImageId,
      );
      if (held) {
        return {
          kind: "variation",
          ref: `${held.bucket}/${held.key}`,
          parentHeldId: held.id,
        };
      }
      const asset = await prisma.generatedImage.findFirst({
        where: { id: input.parentImageId, userId },
        select: { id: true, url: true },
      });
      if (!asset?.url) {
        throw new NotFoundException(
          "The selected variation no longer exists (it expired or was discarded). Pick another one or generate a new image.",
        );
      }
      return { kind: "variation", ref: asset.url, parentAssetId: asset.id };
    }

    const raw = input.sourceImageUrl!;
    let image: SourceImagePayload;
    try {
      image = isDataUri(raw)
        ? decodeImageDataUri(raw)
        : await fetchPublicImage(raw);
    } catch (error) {
      if (error instanceof InvalidSourceImageError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }

    const bucket = this.storageService.getDefaultBucket();
    // Temporary like the rest of the session: removed with the workflow.
    const key = `${HOLD_STORAGE_PREFIX}/${userId}/${workflowId}/references/${Date.now()}-${randomUUID().slice(0, 8)}.${extensionFor(image.mimeType)}`;
    try {
      const uploaded = await this.storageService.uploadBuffer(
        bucket,
        key,
        image.buffer,
        image.mimeType,
      );
      return {
        kind: isDataUri(raw) ? "upload" : "url",
        ref: `${uploaded.bucket}/${uploaded.key}`,
      };
    } catch (error) {
      this.logger.error("Reference image upload failed", {
        userId,
        error: (error as Error).message,
      });
      throw new BadRequestException(
        "We couldn't store your reference image. Please try again.",
      );
    }
  }

  async getJobStatus(
    jobId: string,
    userId: string,
  ): Promise<{
    status: string;
    failedReason?: string;
    result?: HeldImageResult;
  }> {
    const job = await this.thumbnailQueue.getJob(jobId);
    if (!job) {
      return { status: "not_found" };
    }
    if (job.data.userId !== userId) {
      return { status: "not_found" };
    }
    const state = await job.getState();
    return {
      status: state,
      failedReason:
        state === "failed"
          ? getFriendlyError(job.failedReason || "")
          : undefined,
      result:
        state === "completed"
          ? await this.describeResult(job.returnvalue)
          : undefined,
    };
  }

  /** The finished job's (held) image, with a fresh presigned URL. */
  private async describeResult(
    value: unknown,
  ): Promise<HeldImageResult | undefined> {
    const result = value as {
      key?: string;
      bucket?: string;
      imageId?: string;
      parentImageId?: string | null;
      workflowId?: string | null;
      held?: boolean;
    } | null;
    if (!result?.key || !result.bucket || !result.imageId) return undefined;
    try {
      return {
        imageId: result.imageId,
        url: await this.storageService.getPresignedDownloadUrl(
          result.bucket,
          result.key,
          900,
        ),
        parentImageId: result.parentImageId ?? null,
        workflowId: result.workflowId ?? null,
        held: result.held ?? false,
      };
    } catch {
      return undefined;
    }
  }

  /** "Save asset": promote a held image, discarding the rest of its session. */
  async saveHeldImage(
    userId: string,
    heldId: string,
    options: { discardOthers?: boolean } = {},
  ) {
    return this.holdService.save(userId, heldId, options);
  }

  /** "Leave anyway": discard every held image of a session. */
  async discardWorkflow(userId: string, workflowId: string) {
    if (!isValidWorkflowId(workflowId)) {
      throw new BadRequestException("Invalid workflow id");
    }
    return this.holdService.discardWorkflow(userId, workflowId);
  }

  async getUserImages(userId: string, page = 1, limit = 20): Promise<any> {
    const skip = (page - 1) * limit;

    const [images, total] = await Promise.all([
      prisma.generatedImage.findMany({
        where: { userId, toolId: "thumbnail-generator" },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.generatedImage.count({
        where: { userId, toolId: "thumbnail-generator" },
      }),
    ]);

    const imagesWithUrls = await Promise.all(
      images.map(async (img) => {
        let url = img.url || "";
        if (img.url && !img.url.startsWith("http")) {
          const parts = img.url.split("/");
          const bucket = parts[0] || "";
          const key = parts.slice(1).join("/");
          if (bucket && key) {
            try {
              url = await this.storageService.getPresignedDownloadUrl(
                bucket,
                key,
                3600,
              );
            } catch {
              url = img.url;
            }
          }
        }
        return { ...img, url };
      }),
    );

    return {
      data: imagesWithUrls,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  private async selectProviderSlug(
    requestedProvider?: string,
  ): Promise<string> {
    if (requestedProvider) {
      return resolveProviderSlug(requestedProvider);
    }

    // Default to first active free provider if none requested
    return "z-image-turbo";
  }

  private selectProviderName(user: any, slug: string): string {
    // If the requested provider is not registered at runtime, fall back to a
    // registered provider respecting the user's plan.
    if (this.providerRegistry.isRegistered(slug as any)) {
      return slug;
    }

    if (user.plan === "FREE") {
      const freeProviders = this.providerRegistry.getFreeProviders();
      const firstFree = freeProviders[0];
      if (firstFree) {
        return firstFree.name;
      }
    }

    const allProviders = this.providerRegistry.getAllProviders();
    const first = allProviders[0];
    if (first) {
      return first.name;
    }

    return slug;
  }
}
