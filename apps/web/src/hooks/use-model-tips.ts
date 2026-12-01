"use client";

import { useMemo } from "react";
import { modelCategoryOf } from "@creator-hub/shared-types";
import {
  modelUses,
  type ModelBadge,
  type ModelUse,
  type TipModel,
} from "@/lib/model-tips";
import { useI18n } from "@/i18n/i18n-provider";

const GENERAL_USE = {
  text: "generalText",
  image: "generalImage",
  video: "generalVideo",
} as const;

/**
 * Translated model tips ("Best for fast results and long documents") and
 * badge labels, for the model menu and Settings → AI models.
 */
export function useModelTips() {
  const { t, intlLocale } = useI18n();

  return useMemo(() => {
    const list = new Intl.ListFormat(intlLocale, {
      style: "long",
      type: "conjunction",
    });
    const useLabel = (use: ModelUse) => t(`providerSelect.uses.${use}`);

    return {
      /** What the model is best for, in one short sentence. */
      tip: (model: TipModel): string => {
        const uses = modelUses(model);
        const phrases =
          uses.length > 0
            ? uses.map(useLabel)
            : [
                t(
                  `providerSelect.uses.${GENERAL_USE[modelCategoryOf(model.taskType) ?? "text"]}`,
                ),
              ];
        return t("providerSelect.bestFor", { uses: list.format(phrases) });
      },
      badge: (badge: ModelBadge): string => t(`providerSelect.badges.${badge}`),
    };
  }, [t, intlLocale]);
}
