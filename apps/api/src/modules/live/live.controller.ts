import {
  Body,
  Controller,
  Delete,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser, JwtAuthGuard, Public } from "@creator-hub/auth";
import { CreateRouletteDto, PeekRouletteDto } from "./dto/live.dto";
import { LiveService } from "./live.service";

/**
 * Games → Roulette (ARCHITECTURE.md §14j). Creators only: viewers never
 * call REST — they join with the share link over the `/live` socket.
 */
@Controller("live/roulettes")
@UseGuards(JwtAuthGuard)
export class LiveController {
  constructor(private readonly live: LiveService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async create(
    @CurrentUser("id") userId: string,
    @Body() dto: CreateRouletteDto,
  ) {
    return {
      success: true,
      data: await this.live.createRoulette(userId, dto.config),
    };
  }

  @Post(":roomId/host-token")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  hostToken(
    @CurrentUser("id") userId: string,
    @Param("roomId") roomId: string,
  ) {
    return { success: true, data: this.live.hostToken(userId, roomId) };
  }

  @Delete(":roomId")
  close(@CurrentUser("id") userId: string, @Param("roomId") roomId: string) {
    return { success: true, data: this.live.close(userId, roomId) };
  }
}

/**
 * Viewers (no account): what the invite screen shows before typing a name.
 * Only answers for a valid, current share link.
 */
@Controller("live")
export class LivePublicController {
  constructor(private readonly live: LiveService) {}

  @Public()
  @Post("peek")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  peek(@Body() dto: PeekRouletteDto) {
    return { success: true, data: this.live.peek(dto.token) };
  }
}
