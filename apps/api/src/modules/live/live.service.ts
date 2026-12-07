import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { prisma } from "@creator-hub/database";
import type { LiveEngine, LiveError } from "@creator-hub/live-engine";
import { LIVE_ENGINE } from "./live-engine.provider";

/** Engine error → HTTP error with the same machine-readable code. */
export function toHttpError(error: LiveError): HttpException {
  const body = {
    success: false,
    error: { code: error.code, message: error.message, details: error.details },
  };
  switch (error.code) {
    case "INVALID_CONFIG":
    case "BAD_REQUEST":
      return new BadRequestException(body);
    case "FORBIDDEN":
      return new ForbiddenException(body);
    case "ROOM_NOT_FOUND":
      return new NotFoundException(body);
    case "ROOM_CLOSED":
    case "LINK_REVOKED":
      return new GoneException(body);
    case "HOST_ROOM_LIMIT":
      return new ConflictException(body);
    case "INVALID_TOKEN":
    case "TOKEN_EXPIRED":
      return new UnauthorizedException(body);
    default:
      return new HttpException(body, 500);
  }
}

@Injectable()
export class LiveService {
  constructor(@Inject(LIVE_ENGINE) private readonly engine: LiveEngine) {}

  /** The signed-in creator becomes the room's host (Games → Roulette). */
  async createRoulette(userId: string, config: unknown) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, avatarUrl: true },
    });
    if (!user) throw new NotFoundException();
    const result = this.engine.createRoom({
      host: {
        id: user.id,
        displayName: user.name?.trim() || user.email.split("@")[0]!,
        avatarUrl: user.avatarUrl,
      },
      config,
    });
    if (!result.ok) throw toHttpError(result.error);
    return result.value;
  }

  /** Control rights again (new tab, the OBS overlay) — owner only. */
  hostToken(userId: string, roomId: string) {
    const result = this.engine.issueHostToken(roomId, userId);
    if (!result.ok) throw toHttpError(result.error);
    return result.value;
  }

  /** Invite screen before joining. Validates the link like a join would. */
  peek(token: string) {
    const result = this.engine.peek(token);
    if (!result.ok) throw toHttpError(result.error);
    return result.value;
  }

  close(userId: string, roomId: string) {
    const result = this.engine.closeRoom(roomId, userId);
    if (!result.ok) throw toHttpError(result.error);
    return result.value;
  }
}
