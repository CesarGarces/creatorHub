import { Processor, WorkerHost, OnWorkerEvent } from "@nestjs/bullmq";
import { Job } from "bullmq";
import { Inject } from "@nestjs/common";
import { AIEngineService, loadImageInput } from "@creator-hub/ai-engine";
import { CreditService } from "@creator-hub/billing";
import { StorageService, splitStoragePath } from "@creator-hub/storage";
import { prisma } from "@creator-hub/database";
import { Logger, getFriendlyError } from "@creator-hub/shared-utils";
import { PlatformUsageLogger } from "@creator-hub/analytics";
import {
  DomainEventPublisher,
  DOMAIN_EVENT_PUBLISHER,
} from "@creator-hub/domain-events";
import type {
  VideoCompletedEvent,
  VideoFailedEvent,
} from "@creator-hub/shared-types";
import ffmpegPath from "ffmpeg-static";
import {
  VideoSourceService,
  type VideoJobSource,
} from "./video-source.service";
import { execFile } from "child_process";
import { promisify } from "util";
import { writeFile, unlink, readFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";

const execFileAsync = promisify(execFile);

export interface VideoJobData {
  userId: string;
  /** Prompt sent to the model (motion prompt + identity hint for i2v). */
  prompt: string;
  /** The user's own motion prompt (image-to-video), if any. */
  motionPrompt?: string | null;
  /** Starting image (image-to-video): a job-owned copy. */
  source?: VideoJobSource;
  /** @deprecated jobs enqueued before `source` (data URI or URL). */
  imageUrl?: string;
  model: string;
  provider: string;
  providerId?: string;
  providerTier?: "FREE" | "PRO";
  creditCost: number;
  width: number;
  height: number;
  duration?: number;
  audioEnabled?: boolean;
  quality?: string;
}

const VIDEO_COMPLETED_CHANNEL = "video:completed";
const VIDEO_FAILED_CHANNEL = "video:failed";

@Processor("video-generation")
export class VideoProcessor extends WorkerHost {
  private logger = new Logger("VideoProcessor");

  constructor(
    private aiEngine: AIEngineService,
    private creditService: CreditService,
    private storageService: StorageService,
    private usageLogger: PlatformUsageLogger,
    @Inject(DOMAIN_EVENT_PUBLISHER)
    private eventPublisher: DomainEventPublisher,
    private videoSources: VideoSourceService,
  ) {
    super();
  }

  async process(job: Job<VideoJobData>): Promise<{
    userId: string;
    key: string;
    bucket: string;
    videoId: string;
  }> {
    let succeeded = false;
    try {
      const result = await this.generate(job);
      succeeded = true;
      return result;
    } finally {
      // The source copy belongs to the job: drop it once the job is done
      // (after the last attempt, should retries ever be configured).
      const attempts = job.opts?.attempts ?? 1;
      if (succeeded || (job.attemptsMade ?? 0) + 1 >= attempts) {
        await this.videoSources.cleanup(job.data.source?.ref);
      }
    }
  }

  private async generate(job: Job<VideoJobData>): Promise<{
    userId: string;
    key: string;
    bucket: string;
    videoId: string;
  }> {
    const {
      userId,
      prompt,
      imageUrl,
      model,
      provider,
      providerId,
      providerTier,
      creditCost,
      width,
      height,
      duration,
      audioEnabled,
      quality,
    } = job.data;

    this.logger.info(`Processing video job ${job.id}`, {
      userId,
      prompt: prompt.slice(0, 50),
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

    // Image-to-video: the starting image as a data URI, so every provider
    // can use it (they can't reach private/local storage URLs).
    const resolvedImageUrl = await this.resolveSourceImage(job.data);
    this.logger.info(`Video source image`, {
      mode: resolvedImageUrl ? "image-to-video" : "text-to-video",
      sourceKind: job.data.source?.kind ?? (imageUrl ? "legacy" : null),
    });

    const startTime = Date.now();

    let result;
    try {
      result = await this.aiEngine.execute({
        taskType: "video-generation",
        provider: provider as any,
        model: model as any,
        prompt,
        parameters: {
          imageUrl: resolvedImageUrl,
          width,
          height,
          duration,
          audioEnabled,
          quality,
        },
        userId,
        toolId: "video-generator",
      });
    } catch (error) {
      const msg = (error as Error).message || "Unknown AI error";
      this.logger.error(`AI generation failed for video job ${job.id}`, {
        error: msg,
        provider,
      });
      throw new Error(`AI provider error: ${msg}`);
    }

    const output = result.output as { type: string; url: string };
    if (!output?.url) throw new Error("AI provider returned no video URL");

    // Get download headers if provided (e.g. Authorization for OpenRouter)
    const downloadHeaders = result.videoDownloadHeaders || {};

    let buffer: Buffer;
    let mimeType = "video/mp4";

    if (output.url.startsWith("http")) {
      const response = await fetch(output.url, {
        headers: downloadHeaders,
      });
      if (!response.ok)
        throw new Error(
          `Failed to fetch video from provider: ${response.status}`,
        );
      const arrayBuffer = await response.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
      const contentType = response.headers.get("content-type") || "video/mp4";
      mimeType = contentType;
    } else {
      throw new Error(`Unsupported video URL format: ${output.url}`);
    }

    const bucket = this.storageService.getDefaultBucket();
    const key = `${userId}/${Date.now()}-video.mp4`;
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
      this.logger.error(`R2 upload failed for video job ${job.id}`, {
        error: msg,
        bucket,
        key,
      });
      throw new Error(`Storage upload failed: ${msg}`);
    }

    // Extract first frame as thumbnail for social media previews
    let thumbnailKey: string | null = null;
    try {
      thumbnailKey = await this.extractVideoThumbnail(buffer, userId, bucket);
    } catch (error) {
      // Thumbnail extraction is non-critical — log and continue
      this.logger.warn(`Thumbnail extraction failed for video job ${job.id}`, {
        error: (error as Error).message,
      });
    }

    await this.creditService.deduct(
      userId,
      creditCost,
      "video-generator",
      `Generated video: ${prompt.slice(0, 50)}...`,
    );

    const processingTimeMs = Date.now() - startTime;
    const isProModel = providerTier === "PRO";

    const source = job.data.source;
    const video = await prisma.generatedImage.create({
      data: {
        userId,
        toolId: "video-generator",
        providerId,
        type: "VIDEO",
        // What the user asked for (not the identity hint sent with i2v).
        prompt: source ? job.data.motionPrompt || prompt : prompt,
        provider: result.provider,
        storageProvider: this.storageService.getProvider(),
        model: result.model,
        width,
        height,
        url: `${uploadResult.bucket}/${uploadResult.key}`,
        credits: creditCost,
        isProModel,
        metadata:
          thumbnailKey || source
            ? {
                ...(thumbnailKey && {
                  thumbnailKey: `${uploadResult.bucket}/${thumbnailKey}`,
                }),
                ...(source && {
                  mode: "image-to-video",
                  source: { kind: source.kind, ...source.origin },
                  motionPrompt: job.data.motionPrompt ?? null,
                }),
              }
            : undefined,
      },
    });

    this.logger.info(`Video job ${job.id} completed`, {
      videoId: video.id,
      processingTimeMs,
    });

    // Platform usage log
    await this.usageLogger.logUsage({
      userId,
      toolId: "video-generator",
      modelId: model,
      providerSlug: provider,
      duration: processingTimeMs,
      success: true,
      credits: creditCost,
    });

    return {
      userId,
      key: uploadResult.key,
      bucket: uploadResult.bucket,
      videoId: video.id,
    };
  }

  /** Data URI of the job's starting image, or undefined (text-to-video). */
  private async resolveSourceImage(
    data: VideoJobData,
  ): Promise<string | undefined> {
    if (!data.source) return data.imageUrl || undefined; // legacy jobs
    try {
      const path = splitStoragePath(data.source.ref);
      if (!path) throw new Error("invalid storage path");
      const url = await this.storageService.getPresignedDownloadUrl(
        path.bucket,
        path.key,
        600,
      );
      return (await loadImageInput(url)).dataUri;
    } catch (error) {
      this.logger.error("Could not load the video source image", {
        error: (error as Error).message,
        kind: data.source.kind,
      });
      throw new Error(
        "Source image error: the starting image could not be loaded. Attach it again and retry.",
      );
    }
  }

  @OnWorkerEvent("completed")
  async onCompleted(
    job: Job,
    result: { userId: string; key: string; bucket: string; videoId: string },
  ) {
    const event: VideoCompletedEvent = {
      userId: result.userId,
      key: result.key,
      bucket: result.bucket,
      videoId: result.videoId,
    };
    await this.eventPublisher.publish(VIDEO_COMPLETED_CHANNEL, event);
  }

  @OnWorkerEvent("failed")
  async onFailed(job: Job, error: Error) {
    const rawMsg = error?.message || "Unknown error";
    let cleanMessage = rawMsg;
    try {
      const parsed = JSON.parse(rawMsg);
      cleanMessage = parsed?.error?.message || parsed?.message || rawMsg;
    } catch {}

    const userId = job.data?.userId;
    if (userId) {
      const friendlyMessage = getFriendlyError(cleanMessage);
      const event: VideoFailedEvent = {
        userId,
        error: friendlyMessage,
        rawError: cleanMessage,
        jobId: job.id,
      };
      await this.eventPublisher.publish(VIDEO_FAILED_CHANNEL, event);

      // Platform usage log
      await this.usageLogger.logUsage({
        userId,
        toolId: "video-generator",
        modelId: job.data?.model,
        providerSlug: job.data?.provider,
        success: false,
        credits: 0,
        error: friendlyMessage,
      });
    }
  }

  /**
   * Extract the first frame from a video buffer and upload as JPEG thumbnail.
   * Uses ffmpeg-static which bundles a static ffmpeg binary.
   * Returns the R2 key for the thumbnail, or null if extraction fails.
   */
  private async extractVideoThumbnail(
    videoBuffer: Buffer,
    userId: string,
    bucket: string,
  ): Promise<string | null> {
    if (!ffmpegPath) {
      this.logger.warn("ffmpeg-static not available, skipping thumbnail");
      return null;
    }

    const tmpVideoPath = join(tmpdir(), `video-${Date.now()}-input.mp4`);
    const tmpThumbPath = join(tmpdir(), `video-${Date.now()}-thumb.jpg`);

    try {
      // Write video buffer to temp file
      await writeFile(tmpVideoPath, videoBuffer);

      // Extract first frame at 1 second mark (more reliable than 0)
      await execFileAsync(
        ffmpegPath,
        [
          "-i",
          tmpVideoPath,
          "-ss",
          "00:00:01",
          "-vframes",
          "1",
          "-vf",
          "scale=1280:-2", // Max width 1280, maintain aspect ratio
          "-q:v",
          "3", // Good quality JPEG
          "-y", // Overwrite output
          tmpThumbPath,
        ],
        { timeout: 30_000 },
      );

      // Read the thumbnail buffer
      const thumbBuffer = await readFile(tmpThumbPath);
      const thumbKey = `${userId}/${Date.now()}-video_thumb.jpg`;

      // Upload thumbnail to R2
      await this.storageService.uploadBuffer(
        bucket,
        thumbKey,
        thumbBuffer,
        "image/jpeg",
      );

      this.logger.info("Video thumbnail extracted and uploaded", {
        thumbKey,
        size: thumbBuffer.length,
      });

      return thumbKey;
    } catch (error) {
      this.logger.warn("ffmpeg thumbnail extraction failed", {
        error: (error as Error).message,
      });
      return null;
    } finally {
      // Clean up temp files
      try {
        await unlink(tmpVideoPath);
      } catch {}
      try {
        await unlink(tmpThumbPath);
      } catch {}
    }
  }
}
