import { Transform } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import {
  SUPPORT_CATEGORIES,
  SUPPORT_MESSAGE_MAX_LENGTH,
  SUPPORT_TICKET_STATUSES,
  type SupportCategory,
  type SupportTicketStatus,
} from "@creator-hub/shared-types";

/** Trims strings so "   " fails @IsNotEmpty and limits count real text. */
const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

/** POST /support/tickets — the category picked + the user's first message. */
export class CreateSupportTicketDto {
  @IsIn(SUPPORT_CATEGORIES)
  category!: SupportCategory;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(SUPPORT_MESSAGE_MAX_LENGTH)
  message!: string;
}

/** POST …/tickets/:id/messages (user or admin). */
export class SendSupportMessageDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(SUPPORT_MESSAGE_MAX_LENGTH)
  content!: string;
}

/** PUT /admin/support/tickets/:id/status */
export class UpdateSupportTicketStatusDto {
  @IsIn(SUPPORT_TICKET_STATUSES)
  status!: SupportTicketStatus;
}

/** Filters of the admin queue. "active" = OPEN + IN_PROGRESS. */
export const SUPPORT_QUEUE_FILTERS = [
  "active",
  ...SUPPORT_TICKET_STATUSES,
  "all",
] as const;
export type SupportQueueFilter = (typeof SUPPORT_QUEUE_FILTERS)[number];

/** GET /admin/support/tickets */
export class SupportQueueQueryDto {
  @IsOptional()
  @IsIn(SUPPORT_QUEUE_FILTERS)
  status?: SupportQueueFilter;

  @IsOptional()
  @IsIn(SUPPORT_CATEGORIES)
  category?: SupportCategory;

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? value : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? value : Number(value)))
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
