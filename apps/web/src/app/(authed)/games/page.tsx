"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Brain, Gift, Radio, TrendingUp } from "lucide-react";
import { Badge, buttonVariants, cn } from "@creator-hub/ui";
import { TopBar } from "@/components/layout/top-bar";
import { RouletteWheel } from "@/components/live/roulette-wheel";
import { useI18n } from "@/i18n/i18n-provider";
import type { TranslationKey } from "@/i18n/translate";
import { listLiveRooms, type LiveRoomSummary } from "@/lib/live/sessions";

const DEMO_WHEEL = {
  mode: "text" as const,
  segments: ["$1", "×2", "🎁", "$5", "🔥", "$10", "⭐", "$2"].map(
    (label, i) => ({
      id: `demo-${i}`,
      label,
      color: [
        "#00bbd9",
        "#8b5cf6",
        "#22c55e",
        "#f59e0b",
        "#ec4899",
        "#3b82f6",
        "#f97316",
        "#f87171",
      ][i]!,
    }),
  ),
};

const UPCOMING: {
  icon: React.ReactNode;
  nameKey: TranslationKey;
  descriptionKey: TranslationKey;
}[] = [
  {
    icon: <Brain className="h-5 w-5" />,
    nameKey: "games.hub.upcoming.trivia.name",
    descriptionKey: "games.hub.upcoming.trivia.description",
  },
  {
    icon: <TrendingUp className="h-5 w-5" />,
    nameKey: "games.hub.upcoming.predictions.name",
    descriptionKey: "games.hub.upcoming.predictions.description",
  },
  {
    icon: <Gift className="h-5 w-5" />,
    nameKey: "games.hub.upcoming.giveaway.name",
    descriptionKey: "games.hub.upcoming.giveaway.description",
  },
];

/** Sidebar → Games: the live games a creator can play with their audience. */
export default function GamesPage() {
  const { t, formatDate } = useI18n();
  const [liveRooms, setLiveRooms] = useState<LiveRoomSummary[]>([]);

  useEffect(() => {
    setLiveRooms(listLiveRooms());
  }, []);

  return (
    <>
      <TopBar
        breadcrumbs={[
          { label: t("nav.dashboard"), href: "/dashboard" },
          { label: t("games.hub.title") },
        ]}
      />
      <div className="p-4 sm:p-6 space-y-8 animate-fade-in">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-text">
            {t("games.hub.title")}
          </h1>
          <p className="mt-1 max-w-2xl text-text-muted">
            {t("games.hub.subtitle")}
          </p>
        </div>

        {/* Featured: Live Roulette */}
        <section className="relative overflow-hidden rounded-2xl border border-border bg-surface">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-primary/15 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-28 right-40 h-72 w-72 rounded-full bg-[#8b5cf6]/10 blur-3xl"
          />
          <div className="relative grid grid-cols-1 items-center gap-6 p-5 sm:p-8 md:grid-cols-[1fr_auto]">
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Badge variant="primary" size="sm">
                  <Radio className="mr-1 h-3 w-3" aria-hidden />
                  {t("games.host.live")}
                </Badge>
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-text sm:text-3xl">
                {t("games.hub.roulette.name")}
              </h2>
              <p className="max-w-xl text-text-muted">
                {t("games.hub.roulette.description")}
              </p>
              <p className="text-sm text-text-dim">
                {t("games.hub.roulette.features")}
              </p>
              <Link
                href="/games/roulette"
                className={cn(buttonVariants({ size: "lg" }), "mt-2 gap-2")}
              >
                {t("games.hub.roulette.cta")}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
            <div className="mx-auto w-56 sm:w-64 md:w-72">
              <RouletteWheel
                config={DEMO_WHEEL}
                idle
                ariaLabel={t("games.hub.roulette.name")}
              />
            </div>
          </div>
        </section>

        {/* The creator's live roulettes (this browser) */}
        {liveRooms.length > 0 && (
          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-text-dim">
              {t("games.hub.liveNow")}
            </h2>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
              {liveRooms.map((room) => (
                <li
                  key={room.roomId}
                  className="flex items-center gap-4 px-4 py-3"
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full bg-error animate-live-dot"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-text">
                      {room.title || t("games.hub.roulette.name")}
                    </p>
                    <p className="text-xs text-text-dim">
                      {t(
                        room.mode === "colors"
                          ? "games.create.modeColors"
                          : "games.create.modeText",
                      )}{" "}
                      ·{" "}
                      {t("games.create.slotCount", {
                        count: room.segmentCount,
                      })}{" "}
                      ·{" "}
                      {t("games.hub.expiresAt", {
                        time: formatDate(
                          new Date(room.expiresAt).toISOString(),
                          { timeStyle: "short" },
                        ),
                      })}
                    </p>
                  </div>
                  <Link
                    href={`/games/roulette/${room.roomId}`}
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    {t("games.hub.openPanel")}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Coming soon */}
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-text-dim">
            {t("games.hub.comingSoon")}
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {UPCOMING.map((game) => (
              <div
                key={game.nameKey}
                className="cursor-not-allowed rounded-xl border border-dashed border-border bg-surface p-4 sm:p-5"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-surface-elevated text-text-dim">
                    {game.icon}
                  </div>
                  <div>
                    <h3 className="font-semibold text-text-muted">
                      {t(game.nameKey)}
                    </h3>
                    <p className="text-sm text-text-dim">
                      {t(game.descriptionKey)}
                    </p>
                  </div>
                </div>
                <div className="mt-4">
                  <Badge variant="outline" size="sm">
                    {t("games.hub.comingSoon")}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
