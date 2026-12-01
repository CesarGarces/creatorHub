import { Body, Controller, Get, Param, Post, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser, JwtAuthGuard } from "@creator-hub/auth";
import { SupportService } from "./support.service";
import {
  CreateSupportTicketDto,
  SendSupportMessageDto,
} from "./dto/support.dto";

/** Web app → Support: the signed-in user's own requests only. */
@Controller("support")
@UseGuards(JwtAuthGuard)
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Get("tickets")
  async list(@CurrentUser("id") userId: string) {
    return {
      success: true,
      data: await this.supportService.listUserTickets(userId),
    };
  }

  /** Category + first message. Each new request emails every admin. */
  @Post("tickets")
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  async create(
    @CurrentUser("id") userId: string,
    @Body() dto: CreateSupportTicketDto,
  ) {
    return {
      success: true,
      data: await this.supportService.createTicket(userId, dto),
    };
  }

  @Get("tickets/:id")
  async get(@CurrentUser("id") userId: string, @Param("id") ticketId: string) {
    return {
      success: true,
      data: await this.supportService.getUserTicket(userId, ticketId),
    };
  }

  @Post("tickets/:id/messages")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async send(
    @CurrentUser("id") userId: string,
    @Param("id") ticketId: string,
    @Body() dto: SendSupportMessageDto,
  ) {
    return {
      success: true,
      data: await this.supportService.addUserMessage(
        userId,
        ticketId,
        dto.content,
      ),
    };
  }
}
