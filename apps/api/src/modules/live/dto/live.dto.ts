import { IsObject, IsString, MaxLength } from "class-validator";

/**
 * POST /live/roulettes. The roulette itself (`colors` | `text` mode, N
 * slots) is validated by the engine's `validateRouletteConfig` — the same
 * rules the web form runs — which answers field paths (`slots[3]`).
 */
export class CreateRouletteDto {
  @IsObject()
  config!: Record<string, unknown>;
}

/**
 * POST /live/peek — the share link's token travels in the body, never in
 * the URL (URLs end up in access logs; the link keeps it in the #fragment).
 */
export class PeekRouletteDto {
  @IsString()
  @MaxLength(1024)
  token!: string;
}
