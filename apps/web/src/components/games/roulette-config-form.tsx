"use client";

import { useMemo, useRef, useState } from "react";
import { ClipboardList, Palette, Plus, Type, X } from "lucide-react";
import { toast } from "sonner";
import { Button, cn } from "@creator-hub/ui";
import {
  assignPaletteColors,
  normalizeHexColor,
  ROULETTE_LIMITS,
  SPIN_TIMING,
  validateRouletteConfig,
  WHEEL_PALETTE,
  type ConfigIssue,
  type RouletteConfig,
  type RouletteMode,
} from "@creator-hub/live-engine/client";
import { useI18n } from "@/i18n/i18n-provider";
import type { TranslationKey } from "@/i18n/translate";
import { RouletteWheel } from "@/components/live/roulette-wheel";

/** Platform palette first, then classic roulette colors. */
const SWATCHES = [
  ...WHEEL_PALETTE,
  "#dc2626",
  "#111827",
  "#f1f5f9",
  "#16a34a",
  "#eab308",
  "#a855f7",
  "#14b8a6",
  "#64748b",
];

interface ColorItem {
  key: number;
  color: string;
  label: string;
}

interface TextItem {
  key: number;
  text: string;
}

export interface RouletteFormValue {
  mode: RouletteMode;
  title: string;
  colors: Omit<ColorItem, "key">[];
  slots: string[];
  spinDurationSec: number;
}

/** The untrusted input the server validates (same shape as the form). */
export function toConfigInput(value: RouletteFormValue) {
  const base = {
    title: value.title,
    spinDurationMs: value.spinDurationSec * 1000,
  };
  return value.mode === "colors"
    ? {
        ...base,
        mode: "colors" as const,
        colors: value.colors.map((c) =>
          c.label.trim() ? { color: c.color, label: c.label } : c.color,
        ),
      }
    : { ...base, mode: "text" as const, slots: value.slots };
}

/**
 * What the preview draws while the form is still incomplete: one segment
 * per slot (empty ones as "Option N"), never fewer than two.
 */
export function previewConfig(
  value: RouletteFormValue,
  validated: RouletteConfig | null,
  placeholder: (n: number) => string,
): Pick<RouletteConfig, "mode" | "segments"> {
  if (validated) return validated;
  if (value.mode === "colors") {
    const segments = value.colors
      .map((c, i) => ({
        id: `p${i}`,
        label: c.label || "",
        color: normalizeHexColor(c.color) ?? "#1a2236",
      }))
      .slice(0, ROULETTE_LIMITS.MAX_SEGMENTS);
    while (segments.length < 2)
      segments.push({
        id: `pad${segments.length}`,
        label: "",
        color: "#1a2236",
      });
    return { mode: "colors", segments };
  }
  const count = Math.max(
    2,
    Math.min(value.slots.length, ROULETTE_LIMITS.MAX_SEGMENTS),
  );
  const colors = assignPaletteColors(count);
  return {
    mode: "text",
    segments: Array.from({ length: count }, (_, i) => ({
      id: `p${i}`,
      label: value.slots[i]?.trim() || placeholder(i + 1),
      color: colors[i]!,
    })),
  };
}

/** Index of the slot / color an issue points at (`slots[3]` → 3). */
function issueIndex(issue: ConfigIssue): number | null {
  const m = /^(?:slots|colors)\[(\d+)\]/.exec(issue.path);
  return m ? Number(m[1]) : null;
}

let nextKey = 1;
const key = () => nextKey++;

export function RouletteConfigForm({
  onSubmit,
}: {
  onSubmit: (config: ReturnType<typeof toConfigInput>) => Promise<void>;
}) {
  const { t, formatNumber } = useI18n();
  const [mode, setMode] = useState<RouletteMode>("text");
  const [title, setTitle] = useState("");
  const [colors, setColors] = useState<ColorItem[]>(() =>
    [
      "#dc2626",
      "#111827",
      "#dc2626",
      "#111827",
      "#dc2626",
      "#111827",
      "#16a34a",
    ].map((color) => ({
      key: key(),
      color,
      label: "",
    })),
  );
  const [slots, setSlots] = useState<TextItem[]>(() => [
    { key: key(), text: "" },
    { key: key(), text: "" },
  ]);
  const [durationSec, setDurationSec] = useState(
    SPIN_TIMING.DEFAULT_DURATION_MS / 1000,
  );
  const [customColor, setCustomColor] = useState("#00bbd9");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const slotRefs = useRef(new Map<number, HTMLInputElement>());

  const value: RouletteFormValue = {
    mode,
    title,
    colors: colors.map(({ color, label }) => ({ color, label })),
    slots: slots.map((s) => s.text),
    spinDurationSec: durationSec,
  };
  const input = toConfigInput(value);
  // Re-validate only when the content changes (1,000 slots stay cheap).
  const inputKey = JSON.stringify(input);
  const validation = useMemo(
    () => validateRouletteConfig(JSON.parse(inputKey)),
    [inputKey],
  );
  const issues = validation.ok ? [] : validation.errors;
  const issueAt = (index: number) =>
    showErrors ? issues.find((i) => issueIndex(i) === index) : undefined;
  const listIssue = showErrors
    ? issues.find((i) => i.path === "slots" || i.path === "colors")
    : undefined;
  const titleIssue = issues.find((i) => i.path === "title");
  const preview = previewConfig(
    value,
    validation.ok ? validation.value : null,
    (n) => t("games.create.slotPlaceholder", { number: n }),
  );
  const count = mode === "colors" ? colors.length : slots.length;

  const focusSlot = (k: number) =>
    requestAnimationFrame(() => slotRefs.current.get(k)?.focus());

  const addSlot = (after?: number) => {
    const item = { key: key(), text: "" };
    setSlots((list) => {
      const at =
        after === undefined
          ? list.length
          : list.findIndex((s) => s.key === after) + 1;
      return [...list.slice(0, at), item, ...list.slice(at)];
    });
    focusSlot(item.key);
  };

  const removeSlot = (k: number) => {
    setSlots((list) => {
      const i = list.findIndex((s) => s.key === k);
      const previous = list[i - 1] ?? list[i + 1];
      if (previous) focusSlot(previous.key);
      return list.filter((s) => s.key !== k);
    });
  };

  const applyBulk = () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    setSlots((list) => [
      ...list.filter((s) => s.text.trim()),
      ...lines.map((text) => ({ key: key(), text })),
    ]);
    setBulkText("");
    setBulkOpen(false);
  };

  const submit = async () => {
    setShowErrors(true);
    if (!validation.ok) {
      const first = issues.map(issueIndex).find((i) => i !== null);
      if (mode === "text" && first !== undefined && first !== null) {
        const k = slots[first]?.key;
        if (k !== undefined) focusSlot(k);
      }
      toast.error(t("games.create.fixErrors"));
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(input);
    } finally {
      setSubmitting(false);
    }
  };

  const errorText = (issue: ConfigIssue | undefined) =>
    issue ? t(`games.create.errors.${issue.code}` as TranslationKey) : null;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_460px]">
      {/* ── Form ── */}
      <div className="space-y-6">
        <section className="rounded-xl border border-border bg-surface p-4 sm:p-5 space-y-5">
          <div>
            <label
              htmlFor="roulette-title"
              className="mb-1.5 block text-sm font-medium text-text"
            >
              {t("games.create.titleLabel")}
            </label>
            <input
              id="roulette-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={ROULETTE_LIMITS.MAX_TITLE_LENGTH}
              placeholder={t("games.create.titlePlaceholder")}
              className="h-11 w-full rounded-lg border border-border bg-surface-elevated px-3 text-sm text-text placeholder:text-text-dim focus:outline-none focus:ring-2 focus:ring-primary"
            />
            {titleIssue && (
              <p className="mt-1 text-xs text-error">{errorText(titleIssue)}</p>
            )}
          </div>

          <div>
            <p id="mode-label" className="mb-2 text-sm font-medium text-text">
              {t("games.create.modeLabel")}
            </p>
            <div
              role="radiogroup"
              aria-labelledby="mode-label"
              className="grid grid-cols-2 gap-3"
            >
              {(
                [
                  {
                    id: "colors",
                    icon: <Palette className="h-5 w-5" />,
                    label: "games.create.modeColors",
                    hint: "games.create.modeColorsHint",
                  },
                  {
                    id: "text",
                    icon: <Type className="h-5 w-5" />,
                    label: "games.create.modeText",
                    hint: "games.create.modeTextHint",
                  },
                ] as const
              ).map((option) => {
                const active = mode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      setMode(option.id);
                      setShowErrors(false);
                    }}
                    className={cn(
                      "flex items-center gap-3 rounded-xl border p-3 text-left transition-all sm:p-4",
                      active
                        ? "border-primary bg-primary/10 shadow-lg shadow-primary/10"
                        : "border-border bg-surface-elevated hover:border-text-dim",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "bg-surface text-text-muted",
                      )}
                    >
                      {option.icon}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-text">
                        {t(option.label)}
                      </span>
                      <span className="block truncate text-xs text-text-dim">
                        {t(option.hint)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {mode === "colors" ? (
          <section className="rounded-xl border border-border bg-surface p-4 sm:p-5 space-y-5">
            <div>
              <p className="mb-2 text-sm font-medium text-text">
                {t("games.create.paletteLabel")}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {SWATCHES.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() =>
                      setColors((list) => [
                        ...list,
                        { key: key(), color, label: "" },
                      ])
                    }
                    aria-label={`${t("games.create.addColor")} ${color}`}
                    className="h-9 w-9 rounded-lg border-2 border-white/10 shadow-sm transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    style={{ backgroundColor: color }}
                  />
                ))}
                <span className="mx-1 h-7 w-px bg-border" aria-hidden />
                <label className="flex items-center gap-2 text-xs text-text-muted">
                  <input
                    type="color"
                    value={customColor}
                    onChange={(e) => setCustomColor(e.target.value)}
                    className="h-9 w-11 cursor-pointer rounded-lg border border-border bg-surface-elevated p-1"
                    aria-label={t("games.create.customColor")}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setColors((list) => [
                        ...list,
                        { key: key(), color: customColor, label: "" },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    {t("games.create.addColor")}
                  </Button>
                </label>
              </div>
            </div>

            <div>
              <p className="mb-2 text-sm font-medium text-text">
                {t("games.create.selectedColors", { count: colors.length })}
              </p>
              <ol className="space-y-2">
                {colors.map((item, i) => {
                  const issue = issueAt(i);
                  return (
                    <li key={item.key} className="flex items-center gap-2">
                      <span className="w-6 text-right text-xs tabular-nums text-text-dim">
                        {i + 1}
                      </span>
                      <span
                        className="h-9 w-9 shrink-0 rounded-lg border-2 border-white/10"
                        style={{ backgroundColor: item.color }}
                        aria-hidden
                      />
                      <span className="w-20 font-mono text-xs uppercase text-text-muted">
                        {item.color}
                      </span>
                      <input
                        value={item.label}
                        onChange={(e) =>
                          setColors((list) =>
                            list.map((c) =>
                              c.key === item.key
                                ? { ...c, label: e.target.value }
                                : c,
                            ),
                          )
                        }
                        maxLength={ROULETTE_LIMITS.MAX_LABEL_LENGTH}
                        placeholder={t("games.create.captionPlaceholder")}
                        aria-invalid={issue ? true : undefined}
                        className={cn(
                          "h-9 min-w-0 flex-1 rounded-lg border bg-surface-elevated px-3 text-sm text-text placeholder:text-text-dim focus:outline-none focus:ring-2 focus:ring-primary",
                          issue ? "border-error" : "border-border",
                        )}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setColors((list) =>
                            list.filter((c) => c.key !== item.key),
                          )
                        }
                        aria-label={t("games.create.removeColor", {
                          number: i + 1,
                        })}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-dim hover:bg-surface-elevated hover:text-error"
                      >
                        <X className="h-4 w-4" aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ol>
              {listIssue && (
                <p className="mt-2 text-xs text-error">
                  {errorText(listIssue)}
                </p>
              )}
            </div>
          </section>
        ) : (
          <section className="rounded-xl border border-border bg-surface p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-text">
                {t("games.create.slotsLabel")}{" "}
                <span className="ml-1 rounded-full bg-surface-elevated px-2 py-0.5 text-xs text-text-muted">
                  {t("games.create.slotCount", {
                    count: formatNumber(slots.length),
                  })}
                </span>
              </p>
              <button
                type="button"
                onClick={() => setBulkOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                <ClipboardList className="h-3.5 w-3.5" aria-hidden />
                {t("games.create.bulkAdd")}
              </button>
            </div>

            {bulkOpen && (
              <div className="mb-4 space-y-2 rounded-lg border border-border bg-surface-elevated p-3 animate-fade-in">
                <textarea
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  rows={5}
                  placeholder={t("games.create.bulkHint")}
                  aria-label={t("games.create.bulkHint")}
                  className="w-full resize-y rounded-md border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-dim focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setBulkOpen(false)}
                  >
                    {t("games.create.bulkCancel")}
                  </Button>
                  <Button type="button" size="sm" onClick={applyBulk}>
                    {t("games.create.bulkApply")}
                  </Button>
                </div>
              </div>
            )}

            <ol className="space-y-2">
              {slots.map((item, i) => {
                const issue = issueAt(i);
                return (
                  <li key={item.key}>
                    <div className="flex items-center gap-2">
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold tabular-nums"
                        style={{
                          backgroundColor:
                            preview.segments[i]?.color ?? "#1a2236",
                          color: "#0b0f19",
                        }}
                        aria-hidden
                      >
                        {i + 1}
                      </span>
                      <input
                        ref={(el) => {
                          if (el) slotRefs.current.set(item.key, el);
                          else slotRefs.current.delete(item.key);
                        }}
                        value={item.text}
                        onChange={(e) =>
                          setSlots((list) =>
                            list.map((s) =>
                              s.key === item.key
                                ? { ...s, text: e.target.value }
                                : s,
                            ),
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addSlot(item.key);
                          } else if (
                            e.key === "Backspace" &&
                            item.text === "" &&
                            slots.length > 2
                          ) {
                            e.preventDefault();
                            removeSlot(item.key);
                          }
                        }}
                        maxLength={ROULETTE_LIMITS.MAX_LABEL_LENGTH}
                        placeholder={t("games.create.slotPlaceholder", {
                          number: i + 1,
                        })}
                        aria-label={t("games.create.slotPlaceholder", {
                          number: i + 1,
                        })}
                        aria-invalid={issue ? true : undefined}
                        className={cn(
                          "h-10 min-w-0 flex-1 rounded-lg border bg-surface-elevated px-3 text-sm text-text placeholder:text-text-dim focus:outline-none focus:ring-2 focus:ring-primary",
                          issue ? "border-error" : "border-border",
                        )}
                      />
                      <button
                        type="button"
                        onClick={() => removeSlot(item.key)}
                        disabled={slots.length <= 2}
                        aria-label={t("games.create.removeSlot", {
                          number: i + 1,
                        })}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-text-dim hover:bg-surface-elevated hover:text-error disabled:pointer-events-none disabled:opacity-30"
                      >
                        <X className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                    {issue && (
                      <p className="ml-11 mt-1 text-xs text-error">
                        {errorText(issue)}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>

            <button
              type="button"
              onClick={() => addSlot()}
              disabled={slots.length >= ROULETTE_LIMITS.MAX_SEGMENTS}
              className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-primary/50 text-sm font-semibold text-primary transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-40"
            >
              <Plus className="h-4 w-4" aria-hidden />
              {t("games.create.addSlot")}
            </button>
            <p className="mt-2 text-center text-xs text-text-dim">
              {t("games.create.noLimitHint")}
            </p>
            {listIssue && (
              <p className="mt-2 text-center text-xs text-error">
                {errorText(listIssue)}
              </p>
            )}
          </section>
        )}

        <section className="rounded-xl border border-border bg-surface p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="spin-duration"
              className="text-sm font-medium text-text"
            >
              {t("games.create.durationLabel")}
            </label>
            <span className="text-sm font-semibold tabular-nums text-primary">
              {t("games.create.seconds", { count: durationSec })}
            </span>
          </div>
          <input
            id="spin-duration"
            type="range"
            min={SPIN_TIMING.MIN_DURATION_MS / 1000}
            max={SPIN_TIMING.MAX_DURATION_MS / 1000}
            step={1}
            value={durationSec}
            onChange={(e) => setDurationSec(Number(e.target.value))}
            className="mt-3 w-full accent-[var(--color-primary)]"
          />
        </section>
      </div>

      {/* ── Live preview + go live ── */}
      {/* Below the sticky top bar (h-14) */}
      <aside className="lg:sticky lg:top-[4.5rem] lg:self-start">
        <div className="relative overflow-hidden rounded-2xl border border-border bg-surface p-5">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-primary/15 blur-3xl"
          />
          <div className="relative">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-text-dim">
                {t("games.create.previewTitle")}
              </h2>
              <span className="rounded-full bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text-muted">
                {t("games.create.slotCount", { count: formatNumber(count) })}
              </span>
            </div>
            <div className="mx-auto w-full max-w-[380px]">
              <RouletteWheel
                config={preview}
                ariaLabel={t("games.create.previewTitle")}
              />
            </div>
            <p className="mt-4 text-center text-sm font-semibold text-text">
              {title.trim() || t("games.hub.roulette.name")}
            </p>
            <p className="mt-1 text-center text-xs text-text-dim">
              {t("games.create.previewHint", {
                count: formatNumber(preview.segments.length),
              })}
            </p>
            {validation.ok && validation.warnings.length > 0 && (
              <p className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
                {t("games.create.adjacentWarning")}
              </p>
            )}
            <Button
              type="button"
              size="lg"
              variant="glow"
              className="mt-5 w-full"
              isLoading={submitting}
              onClick={submit}
            >
              {submitting
                ? t("games.create.creating")
                : t("games.create.submit")}
            </Button>
          </div>
        </div>
      </aside>
    </div>
  );
}
