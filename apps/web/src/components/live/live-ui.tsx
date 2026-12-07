"use client";

import { Eye, Volume2, VolumeX } from "lucide-react";
import { cn } from "@creator-hub/ui";
import type { SpinResult } from "@creator-hub/live-engine/client";
import { useI18n } from "@/i18n/i18n-provider";
import type { JoinTicker as JoinTickerData } from "@/hooks/use-live-room";

/** Pulsing red "LIVE" pill, as on streaming platforms. */
export function LiveBadge({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-error-solid/90 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white shadow-lg shadow-error/30",
        className,
      )}
    >
      <span
        className="h-1.5 w-1.5 rounded-full bg-white animate-live-dot"
        aria-hidden
      />
      {label}
    </span>
  );
}

export function ViewerCount({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  const { t, formatNumber } = useI18n();
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/80 px-3 py-1 text-xs font-medium text-text backdrop-blur",
        className,
      )}
      aria-live="polite"
    >
      <Eye className="h-3.5 w-3.5 text-primary" aria-hidden />
      {t("games.live.watching", { count: formatNumber(count) })}
    </span>
  );
}

export function HostAvatar({
  name,
  avatarUrl,
  size = "md",
  online,
}: {
  name: string;
  avatarUrl: string | null;
  size?: "sm" | "md" | "lg";
  online?: boolean;
}) {
  const box = {
    sm: "h-8 w-8 text-sm",
    md: "h-10 w-10 text-base",
    lg: "h-16 w-16 text-2xl",
  }[size];
  return (
    <span className={cn("relative inline-flex shrink-0", box)}>
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt=""
          className={cn(
            "rounded-full object-cover ring-2 ring-primary/60",
            box,
          )}
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            "flex items-center justify-center rounded-full bg-gradient-to-br from-primary to-[#8b5cf6] font-bold text-primary-foreground ring-2 ring-primary/40",
            box,
          )}
        >
          {name.charAt(0).toUpperCase()}
        </span>
      )}
      {online !== undefined && (
        <span
          aria-hidden
          className={cn(
            "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-bg",
            online ? "bg-secondary" : "bg-text-dim",
          )}
        />
      )}
    </span>
  );
}

/** "Luis, Marta and 12 more joined" — one line per presence batch. */
export function JoinTicker({
  joins,
  className,
}: {
  joins: JoinTickerData | null;
  className?: string;
}) {
  const { t, formatNumber } = useI18n();
  if (!joins || joins.names.length === 0) return null;
  const shown = joins.names.slice(0, 3);
  const more = joins.names.length - shown.length + joins.overflow;
  const names = shown.join(", ");
  return (
    <div
      key={joins.at}
      className={cn(
        "pointer-events-none inline-flex max-w-full items-center gap-2 truncate rounded-full border border-primary/30 bg-surface/85 px-3 py-1.5 text-xs text-text shadow-lg shadow-black/30 backdrop-blur animate-live-ticker",
        className,
      )}
    >
      <span className="text-primary" aria-hidden>
        ●
      </span>
      <span className="truncate">
        {more > 0
          ? t("games.live.joinedMore", { names, count: formatNumber(more) })
          : t("games.live.joined", { names })}
      </span>
    </div>
  );
}

/** The winning slot, big. Colors mode shows the swatch as the answer. */
export function ResultCard({
  result,
  spinNumber,
  mode,
  className,
}: {
  result: SpinResult;
  spinNumber: number;
  mode: "colors" | "text";
  className?: string;
}) {
  const { t } = useI18n();
  const { segment } = result;
  return (
    <div
      role="status"
      className={cn(
        "relative overflow-hidden rounded-2xl border border-primary/40 bg-surface/90 px-5 py-4 shadow-2xl shadow-primary/20 backdrop-blur animate-live-pop",
        className,
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          background: `radial-gradient(circle at 15% 50%, ${segment.color}, transparent 60%)`,
        }}
      />
      <div className="relative flex items-center gap-4">
        <span
          aria-hidden
          className="h-12 w-12 shrink-0 rounded-xl ring-2 ring-white/80 shadow-lg"
          style={{ backgroundColor: segment.color }}
        />
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
            {t("games.live.result")} ·{" "}
            {t("games.live.spinNumber", { count: spinNumber })}
          </p>
          <p className="truncate text-2xl font-extrabold text-text sm:text-3xl">
            {mode === "colors" &&
            segment.label === segment.color.toUpperCase() ? (
              <span className="font-mono">{segment.label}</span>
            ) : (
              segment.label
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Sound on/off. While the browser still blocks audio (no tap yet, e.g. a
 * guest who came back with a saved identity), it asks for a tap.
 */
export function SoundToggle({
  muted,
  unlocked,
  onToggle,
  onUnlock,
  className,
}: {
  muted: boolean;
  unlocked: boolean;
  onToggle: () => void;
  onUnlock: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  if (!muted && !unlocked) {
    return (
      <button
        type="button"
        onClick={onUnlock}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border border-primary/50 bg-primary/15 px-3 py-1 text-xs font-semibold text-primary animate-pulse-glow",
          className,
        )}
      >
        <Volume2 className="h-3.5 w-3.5" aria-hidden />
        {t("games.live.sound.enable")}
      </button>
    );
  }
  const label = muted
    ? t("games.live.sound.unmute")
    : t("games.live.sound.mute");
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-pressed={!muted}
      title={label}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface/80 text-text-muted backdrop-blur transition-colors hover:text-text",
        className,
      )}
    >
      {muted ? (
        <VolumeX className="h-4 w-4" aria-hidden />
      ) : (
        <Volume2 className="h-4 w-4 text-primary" aria-hidden />
      )}
    </button>
  );
}
