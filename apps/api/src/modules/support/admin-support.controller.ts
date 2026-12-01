import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser, JwtAuthGuard } from "@creator-hub/auth";
import { AdminGuard } from "../admin/admin.guard";
import { SupportService } from "./support.service";
import {
  SendSupportMessageDto,
  SupportQueueQueryDto,
  UpdateSupportTicketStatusDto,
} from "./dto/support.dto";

/** Admin → Support: the queue of requests and the chat with each user. */
@Controller("admin/support")
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminSupportController {
  constructor(private readonly supportService: SupportService) {}

  @Get("tickets")
  listQueue(@Query() query: SupportQueueQueryDto) {
    return this.supportService.listQueue(query);
  }

  @Get("tickets/:id")
  get(@Param("id") ticketId: string) {
    return this.supportService.getTicketForAdmin(ticketId);
  }

  @Post("tickets/:id/messages")
  reply(
    @CurrentUser("id") adminId: string,
    @Param("id") ticketId: string,
    @Body() dto: SendSupportMessageDto,
  ) {
    return this.supportService.addAdminMessage(adminId, ticketId, dto.content);
  }

  @Put("tickets/:id/status")
  setStatus(
    @Param("id") ticketId: string,
    @Body() dto: UpdateSupportTicketStatusDto,
  ) {
    return this.supportService.setStatus(ticketId, dto.status);
  }
}
