import { Body, Controller, Delete, Get, Put, UseGuards } from "@nestjs/common";
import { CurrentUser, JwtAuthGuard } from "@creator-hub/auth";
import type { UserModelPreferences } from "@creator-hub/shared-types";
import { ModelPreferencesService } from "./model-preferences.service";
import { UpdateModelPreferencesDto } from "./dto/update-model-preferences.dto";

/**
 * "My models" (Settings → AI models): which models the tools' model menu
 * lists, and which go first (favorites), per category. Next to `/user/dashboard-layout`: both are per-user
 * UI preferences.
 */
@Controller("user/model-preferences")
@UseGuards(JwtAuthGuard)
export class ModelPreferencesController {
  constructor(private readonly preferences: ModelPreferencesService) {}

  @Get()
  getPreferences(
    @CurrentUser("id") userId: string,
  ): Promise<UserModelPreferences> {
    return this.preferences.getPreferences(userId);
  }

  @Put()
  savePreferences(
    @CurrentUser("id") userId: string,
    @Body() dto: UpdateModelPreferencesDto,
  ): Promise<UserModelPreferences> {
    return this.preferences.savePreferences(userId, {
      selections: dto.selections,
      favorites: dto.favorites,
    });
  }

  @Delete()
  resetPreferences(
    @CurrentUser("id") userId: string,
  ): Promise<UserModelPreferences> {
    return this.preferences.resetPreferences(userId);
  }
}
