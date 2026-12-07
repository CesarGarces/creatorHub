import {
  Controller,
  Post,
  Get,
  Delete,
  HttpCode,
  Body,
  Param,
  Query,
  UseGuards,
  BadRequestException,
  HttpException,
} from "@nestjs/common";
import { JwtAuthGuard, CurrentUser } from "@creator-hub/auth";
import { ThumbnailService } from "./thumbnail.service";

@Controller("tools/thumbnail-generator")
@UseGuards(JwtAuthGuard)
export class ThumbnailController {
  constructor(private thumbnailService: ThumbnailService) {}

  @Post("generate")
  async generate(
    @CurrentUser("id") userId: string,
    @Body()
    dto: {
      prompt: string;
      negativePrompt?: string;
      style?: string;
      provider?: string;
      width?: number;
      height?: number;
      aspectRatio?: string;
      /** Generation session: results are held under it until one is saved. */
      workflowId?: string;
      /** Held variation (or saved asset) to edit; the result links to it. */
      parentImageId?: string;
      /** Reference image: base64 data URI upload or public https URL. */
      sourceImageUrl?: string;
      /** @deprecated alias of sourceImageUrl. */
      imageUrl?: string;
      /** Denoising strength (0.1–1) for img2img models. */
      strength?: number;
    },
  ): Promise<{
    success: boolean;
    data: {
      jobId: string;
      workflowId: string;
      parentImageId?: string | null;
      editMode?: string | null;
    };
  }> {
    if (!dto.prompt?.trim()) {
      throw new BadRequestException("Prompt is required");
    }
    if (
      dto.parentImageId !== undefined &&
      dto.parentImageId !== null &&
      (typeof dto.parentImageId !== "string" ||
        !/^[\w-]{1,64}$/.test(dto.parentImageId))
    ) {
      throw new BadRequestException("Invalid source variation id");
    }
    const sourceImageUrl = dto.sourceImageUrl ?? dto.imageUrl;
    if (
      sourceImageUrl !== undefined &&
      sourceImageUrl !== null &&
      typeof sourceImageUrl !== "string"
    ) {
      throw new BadRequestException("Invalid reference image");
    }
    if (
      dto.strength !== undefined &&
      dto.strength !== null &&
      (typeof dto.strength !== "number" || !Number.isFinite(dto.strength))
    ) {
      throw new BadRequestException("Strength must be a number");
    }

    try {
      const result = await this.thumbnailService.generate({
        userId,
        prompt: dto.prompt,
        negativePrompt: dto.negativePrompt,
        style: dto.style,
        provider: dto.provider,
        width: dto.width,
        height: dto.height,
        aspectRatio: dto.aspectRatio,
        workflowId: dto.workflowId || undefined,
        parentImageId: dto.parentImageId || undefined,
        sourceImageUrl: sourceImageUrl || undefined,
        strength: dto.strength ?? undefined,
      });
      return { success: true, data: result };
    } catch (error) {
      // Re-throw NestJS exceptions as-is
      if (error instanceof HttpException) {
        throw error;
      }
      const message = (error as Error).message || "Thumbnail generation failed";
      throw new BadRequestException(message);
    }
  }

  /**
   * "Save asset": promotes a held variation to the assets library. Unless
   * `discardOthers` is false, the rest of its session is discarded.
   */
  @Post("holds/:id/save")
  async saveHeldImage(
    @CurrentUser("id") userId: string,
    @Param("id") id: string,
    @Body() body: { discardOthers?: boolean } = {},
  ) {
    if (!/^[\w-]{1,64}$/.test(id)) {
      throw new BadRequestException("Invalid variation id");
    }
    if (
      body?.discardOthers !== undefined &&
      typeof body.discardOthers !== "boolean"
    ) {
      throw new BadRequestException("discardOthers must be a boolean");
    }
    return {
      success: true,
      data: await this.thumbnailService.saveHeldImage(userId, id, {
        discardOthers: body?.discardOthers,
      }),
    };
  }

  /**
   * "Leave anyway" / "Clear history": discards every held variation of a
   * session (temporary objects included). Idempotent.
   */
  @Delete("workflows/:workflowId")
  @HttpCode(200)
  async discardWorkflow(
    @CurrentUser("id") userId: string,
    @Param("workflowId") workflowId: string,
  ) {
    return {
      success: true,
      data: await this.thumbnailService.discardWorkflow(userId, workflowId),
    };
  }

  @Get("jobs/:jobId/status")
  async getJobStatus(
    @CurrentUser("id") userId: string,
    @Param("jobId") jobId: string,
  ) {
    return this.thumbnailService.getJobStatus(jobId, userId);
  }

  @Get("images")
  async getImages(
    @CurrentUser("id") userId: string,
    @Query("page") page?: number,
    @Query("limit") limit?: number,
  ): Promise<any> {
    return this.thumbnailService.getUserImages(userId, page, limit);
  }
}
