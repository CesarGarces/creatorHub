import { Module } from "@nestjs/common";
import { ModelPreferencesController } from "./model-preferences.controller";
import { ModelPreferencesService } from "./model-preferences.service";

/** Per-user model menu: the models each tool lists (ARCHITECTURE.md §2g). */
@Module({
  controllers: [ModelPreferencesController],
  providers: [ModelPreferencesService],
  exports: [ModelPreferencesService],
})
export class ModelPreferencesModule {}
