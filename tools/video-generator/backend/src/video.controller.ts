import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Query,
  UseGuards,
  BadRequestException,
  HttpException,
} from "@nestjs/common";
import { JwtAuthGuard, CurrentUser } from "@creator-hub/auth";
import { VideoService } from "./video.service";
import { legacyImageUrlSource, parseVideoSource } from "./video-source.service";

@Controller("tools/video-generator")
@UseGuards(JwtAuthGuard)
export class VideoController {
  constructor(private videoService: VideoService) {}

  @Post("generate")
  async generate(
    @CurrentUser("id") userId: string,
    @Body()
    dto: {
      /** Scene prompt, or optional motion prompt when a source is given. */
      prompt?: string;
      /**
       * Starting image (image-to-video): a thumbnail variation on hold, a
       * saved asset, an upload (data URI) or a public https URL.
       */
      source?: unknown;
      /** @deprecated older clients: data URI or URL of the image. */
      imageUrl?: string;
      model?: string;
      provider?: string;
      aspectRatio?: string;
      duration?: number;
      audioEnabled?: boolean;
      quality?: string;
    },
  ): Promise<{
    success: boolean;
    data: { jobId: string; mode: string; sourceKind: string | null };
  }> {
    if (dto.prompt !== undefined && typeof dto.prompt !== "string") {
      throw new BadRequestException("Prompt must be text");
    }
    const source =
      parseVideoSource(dto.source) ?? legacyImageUrlSource(dto.imageUrl);
    try {
      const result = await this.videoService.generate({
        userId,
        prompt: dto.prompt,
        source,
        model: dto.model,
        provider: dto.provider,
        aspectRatio: dto.aspectRatio,
        duration: dto.duration,
        audioEnabled: dto.audioEnabled,
        quality: dto.quality,
      });
      return { success: true, data: result };
    } catch (error) {
      // Re-throw NestJS exceptions as-is
      if (error instanceof HttpException) {
        throw error;
      }
      const message = (error as Error).message || "Video generation failed";
      throw new BadRequestException(message);
    }
  }

  @Get("jobs/:jobId/status")
  async getJobStatus(
    @CurrentUser("id") userId: string,
    @Param("jobId") jobId: string,
  ): Promise<{ status: string; failedReason?: string }> {
    return this.videoService.getJobStatus(jobId, userId);
  }

  @Get("videos")
  async getVideos(
    @CurrentUser("id") userId: string,
    @Query("page") page?: number,
    @Query("limit") limit?: number,
  ): Promise<any> {
    return this.videoService.getUserVideos(userId, page, limit);
  }
}
