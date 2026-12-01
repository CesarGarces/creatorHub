"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BrainCircuit,
  Film,
  ImageIcon,
  Info,
  MessageSquareText,
  RotateCcw,
  Search,
  Star,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  MODEL_CATEGORIES,
  MODEL_CATEGORY_TASK_TYPES,
  isDefaultModelSelections,
  modelCategoryOf,
  type ModelCategory,
} from "@creator-hub/shared-types";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Input,
  Skeleton,
  Switch,
} from "@creator-hub/ui";
import api from "@/lib/api";
import {
  dedupeModels,
  effectiveSelection,
  toggleModelSelection,
} from "@/lib/model-preferences";
import {
  MODEL_BADGE_CLASSES,
  type ModelOption,
} from "@/components/provider-select";
import { modelBadges } from "@/lib/model-tips";
import { useModelTips } from "@/hooks/use-model-tips";
import { useAuthStore } from "@/store/auth.store";
import { useModelPreferencesStore } from "@/store/model-preferences.store";
import { useI18n } from "@/i18n/i18n-provider";

/** Anchor of this section (the model menus' "Manage my models" links here). */
export const MODEL_SETTINGS_ID = "models";

/** Show the search box once the catalog has more models than this. */
const SEARCH_THRESHOLD = 8;

const CATEGORY_ICONS: Record<ModelCategory, LucideIcon> = {
  text: MessageSquareText,
  image: ImageIcon,
  video: Film,
};

const ALL_TASK_TYPES = MODEL_CATEGORIES.map(
  (c) => MODEL_CATEGORY_TASK_TYPES[c],
).join(",");

type Catalog = Record<ModelCategory, ModelOption[]>;

function groupByCategory(models: ModelOption[]): Catalog {
  const catalog: Catalog = { text: [], image: [], video: [] };
  for (const model of dedupeModels(models)) {
    const category = modelCategoryOf(model.taskType);
    if (category) catalog[category].push(model);
  }
  return catalog;
}

const matches = (model: ModelOption, query: string) =>
  !query ||
  model.displayName.toLowerCase().includes(query) ||
  model.modelId.toLowerCase().includes(query);

/**
 * Settings → AI models: per category (text, image, video), the active
 * models with an on/off toggle — the ones switched on are what the tools'
 * model menu (`ProviderSelect`) lists. Every model is on until the user
 * customizes a category; switching them all on again goes back to "all
 * models" (new models then show up by themselves). A category always keeps
 * at least one model. The ★ of a model that is on makes it a favorite:
 * favorites go first in the menu. Every change is saved right away.
 */
export function ModelPreferencesCard() {
  const { t } = useI18n();
  const tips = useModelTips();
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const selections = useModelPreferencesStore((s) => s.selections);
  const favorites = useModelPreferencesStore((s) => s.favorites);
  const isHydrated = useModelPreferencesStore(
    (s) => s.isHydrated && s.ownerId === userId,
  );
  const saveErrors = useModelPreferencesStore((s) => s.saveErrors);
  const load = useModelPreferencesStore((s) => s.load);
  const setSelection = useModelPreferencesStore((s) => s.setSelection);
  const setFavorite = useModelPreferencesStore((s) => s.setFavorite);
  const reset = useModelPreferencesStore((s) => s.reset);

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState("");
  const keepOneHintId = useId();

  // Settings shows the latest saved version (another tab may have changed it).
  useEffect(() => {
    void load(userId, { refresh: true });
  }, [load, userId]);

  const fetchCatalog = useCallback(() => {
    setLoadFailed(false);
    api
      .get<ModelOption[]>("/ai/models", {
        params: { taskTypes: ALL_TASK_TYPES },
      })
      .then((data) =>
        setCatalog(groupByCategory(Array.isArray(data) ? data : [])),
      )
      .catch(() => setLoadFailed(true));
  }, []);

  useEffect(fetchCatalog, [fetchCatalog]);

  // Reached through "Manage my models" (/settings#models).
  useEffect(() => {
    if (window.location.hash === `#${MODEL_SETTINGS_ID}`) {
      document
        .getElementById(MODEL_SETTINGS_ID)
        ?.scrollIntoView({ block: "start" });
    }
  }, []);

  const seenErrors = useRef(saveErrors);
  useEffect(() => {
    if (saveErrors > seenErrors.current) {
      toast.error(t("settings.models.saveFailed"));
    }
    seenErrors.current = saveErrors;
  }, [saveErrors, t]);

  const total = useMemo(
    () =>
      catalog ? MODEL_CATEGORIES.reduce((n, c) => n + catalog[c].length, 0) : 0,
    [catalog],
  );
  const search = query.trim().toLowerCase();
  const disabled = !isHydrated;

  const onReset = async () => {
    await reset();
    if (isDefaultModelSelections(useModelPreferencesStore.getState().saved)) {
      toast.success(t("settings.models.resetDone"));
    }
  };

  return (
    <Card id={MODEL_SETTINGS_ID} className="scroll-mt-20">
      <CardHeader>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-text">
          <BrainCircuit className="h-5 w-5 text-primary" aria-hidden="true" />
          {t("settings.models.title")}
        </h2>
        <p className="text-sm text-text-muted">
          {t("settings.models.description")}
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        {loadFailed ? (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-sm text-text-muted">
              {t("settings.models.loadFailed")}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={fetchCatalog}
              className="pointer-coarse:h-11"
            >
              {t("settings.models.retry")}
            </Button>
          </div>
        ) : !catalog ? (
          <div className="space-y-3" aria-busy="true">
            <span className="sr-only">{t("providerSelect.loading")}</span>
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <>
            {total > SEARCH_THRESHOLD && (
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-dim"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("settings.models.searchPlaceholder")}
                  aria-label={t("settings.models.search")}
                  className="pl-9 pointer-coarse:h-11"
                />
              </div>
            )}

            {MODEL_CATEGORIES.map((category) => {
              const models = catalog[category];
              const ids = models.map((m) => m.modelId);
              const included = new Set(
                effectiveSelection(ids, selections[category]),
              );
              const customized = included.size < ids.length;
              const visible = models.filter((m) => matches(m, search));
              const badges = modelBadges(models);
              const Icon = CATEGORY_ICONS[category];
              const title = t(`settings.models.categories.${category}.title`);
              const headingId = `models-${category}-title`;

              return (
                <section
                  key={category}
                  aria-labelledby={headingId}
                  data-model-category={category}
                >
                  <div className="mb-3">
                    <div className="flex min-h-8 items-center justify-between gap-3">
                      <h3
                        id={headingId}
                        className="flex min-w-0 items-center gap-2 text-sm font-medium text-text"
                      >
                        <Icon
                          className="h-4 w-4 shrink-0 text-primary"
                          aria-hidden="true"
                        />
                        {title}
                      </h3>
                      {models.length > 0 && (
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="text-xs text-text-muted tabular-nums">
                            {customized
                              ? t("settings.models.someShown", {
                                  selected: included.size,
                                  total: ids.length,
                                })
                              : t("settings.models.allShown", {
                                  count: ids.length,
                                })}
                          </span>
                          {customized && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setSelection(category, null)}
                              disabled={disabled}
                              aria-label={t("settings.models.selectAllLabel", {
                                category: title,
                              })}
                              className="pointer-coarse:h-11"
                            >
                              {t("settings.models.selectAll")}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                    <p className="text-xs text-text-muted">
                      {t(`settings.models.categories.${category}.usedBy`)}
                    </p>
                  </div>

                  {models.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border p-4 text-sm text-text-muted">
                      {t("settings.models.emptyCategory")}
                    </p>
                  ) : visible.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border p-4 text-sm text-text-muted">
                      {t("settings.models.noMatches")}
                    </p>
                  ) : (
                    <ul className="divide-y divide-border rounded-xl border border-border">
                      {visible.map((model) => {
                        const checked = included.has(model.modelId);
                        // A tool always needs a model: the last one stays.
                        const isLast = checked && included.size === 1;
                        const fieldId = `model-${category}-${model.id}`;
                        const isFavorite =
                          checked &&
                          favorites[category].includes(model.modelId);
                        return (
                          <li
                            key={model.modelId}
                            className="flex min-h-[52px] items-center gap-2 pr-3 transition-colors hover:bg-surface-elevated/50 sm:pr-4"
                          >
                            <label
                              htmlFor={fieldId}
                              className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-2.5 pl-3 sm:pl-4"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-text">
                                  <span
                                    className="truncate"
                                    title={model.modelId}
                                  >
                                    {model.displayName}
                                  </span>
                                  {model.tier === "pro" && (
                                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-400">
                                      {t("providerSelect.pro")}
                                    </span>
                                  )}
                                  {(badges.get(model.modelId) ?? []).map(
                                    (badge) => (
                                      <span
                                        key={badge}
                                        data-model-badge={badge}
                                        className={`rounded px-1.5 py-0.5 text-[9px] font-semibold whitespace-nowrap ${MODEL_BADGE_CLASSES[badge]}`}
                                      >
                                        {tips.badge(badge)}
                                      </span>
                                    ),
                                  )}
                                </span>
                                <span
                                  data-model-tip
                                  className="mt-0.5 block text-xs text-text-dim"
                                >
                                  {tips.tip(model)}
                                </span>
                              </span>
                              <span className="shrink-0 text-xs text-text-muted tabular-nums">
                                {t("providerSelect.creditsShort", {
                                  count: model.creditCost,
                                })}
                              </span>
                            </label>
                            <button
                              type="button"
                              aria-pressed={isFavorite}
                              aria-label={t("settings.models.favorite", {
                                name: model.displayName,
                              })}
                              disabled={disabled}
                              onClick={() => {
                                // A model that is off is switched on too.
                                if (!checked) {
                                  setSelection(
                                    category,
                                    toggleModelSelection(
                                      ids,
                                      selections[category],
                                      model.modelId,
                                      true,
                                    ),
                                  );
                                }
                                setFavorite(
                                  category,
                                  model.modelId,
                                  !isFavorite,
                                );
                              }}
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-dim transition-colors hover:bg-surface-elevated hover:text-warning focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-40 pointer-coarse:h-11 pointer-coarse:w-11 aria-pressed:text-warning"
                            >
                              <Star
                                className={`h-4 w-4 ${isFavorite ? "fill-current" : ""}`}
                                aria-hidden="true"
                              />
                            </button>
                            <Switch
                              id={fieldId}
                              checked={checked}
                              disabled={disabled || isLast}
                              onCheckedChange={(value) =>
                                setSelection(
                                  category,
                                  toggleModelSelection(
                                    ids,
                                    selections[category],
                                    model.modelId,
                                    value,
                                  ),
                                )
                              }
                              aria-describedby={
                                isLast ? keepOneHintId : undefined
                              }
                            />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </>
        )}

        <p className="flex items-start gap-2 text-xs text-text-muted">
          <Star
            className="mt-px h-3.5 w-3.5 shrink-0 fill-current text-warning"
            aria-hidden="true"
          />
          {t("settings.models.favoritesNote")}
        </p>

        <p className="flex items-start gap-2 text-xs text-text-muted">
          <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span id={keepOneHintId}>{t("settings.models.note")}</span>
        </p>

        <Button
          variant="secondary"
          onClick={onReset}
          disabled={disabled || isDefaultModelSelections(selections)}
          className="gap-2 pointer-coarse:h-11"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          {t("settings.models.reset")}
        </Button>
      </CardContent>
    </Card>
  );
}
