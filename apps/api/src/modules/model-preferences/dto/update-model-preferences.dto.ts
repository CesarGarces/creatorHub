import { applyDecorators } from "@nestjs/common";
import {
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import {
  MAX_FAVORITES_PER_CATEGORY,
  MAX_MODEL_ID_LENGTH,
  MAX_MODELS_PER_CATEGORY,
} from "@creator-hub/shared-types";

/** Same characters Admin → AI Models accepts for a model id. */
const MODEL_ID_PATTERN = /^[\w.\-/:@]+$/;

/** A category's list: null/missing or at most `max` model ids. */
const ModelIdList = (max = MAX_MODELS_PER_CATEGORY) =>
  applyDecorators(
    IsOptional(),
    IsArray(),
    ArrayMaxSize(max),
    IsString({ each: true }),
    MaxLength(MAX_MODEL_ID_LENGTH, { each: true }),
    Matches(MODEL_ID_PATTERN, {
      each: true,
      message: "model ids may only contain letters, numbers and . - _ / : @",
    }),
  );

/** Per category: the chosen model ids, or null for "all models". */
export class ModelSelectionsDto {
  @ModelIdList()
  text?: string[] | null;

  @ModelIdList()
  image?: string[] | null;

  @ModelIdList()
  video?: string[] | null;
}

/** Per category: the favorite model ids (first in the model menu). */
export class ModelFavoritesDto {
  @ModelIdList(MAX_FAVORITES_PER_CATEGORY)
  text?: string[] | null;

  @ModelIdList(MAX_FAVORITES_PER_CATEGORY)
  image?: string[] | null;

  @ModelIdList(MAX_FAVORITES_PER_CATEGORY)
  video?: string[] | null;
}

/**
 * Body of PUT /user/model-preferences. Every category is optional; a
 * missing selection is saved as "all models", a missing favorites list as
 * none (the service normalizes and drops ids of models that don't exist for
 * the category).
 */
export class UpdateModelPreferencesDto {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ModelSelectionsDto)
  selections!: ModelSelectionsDto;

  /** Left out (older clients) = keep the saved favorites. */
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ModelFavoritesDto)
  favorites?: ModelFavoritesDto;
}
