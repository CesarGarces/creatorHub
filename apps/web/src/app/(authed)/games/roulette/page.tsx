"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { TopBar } from "@/components/layout/top-bar";
import { RouletteConfigForm } from "@/components/games/roulette-config-form";
import { useI18n } from "@/i18n/i18n-provider";
import { ApiError } from "@/lib/api";
import { createRoulette } from "@/lib/live/api";
import { rememberLiveRoom, saveHostToken } from "@/lib/live/sessions";

/** Games → Roulette: configure the wheel, go live, get the share link. */
export default function NewRoulettePage() {
  const { t } = useI18n();
  const router = useRouter();

  const create = async (config: unknown) => {
    try {
      const room = await createRoulette(config);
      saveHostToken(room.roomId, room.hostToken);
      rememberLiveRoom({
        roomId: room.roomId,
        title: room.config.title,
        mode: room.config.mode,
        segmentCount: room.config.segments.length,
        shareUrl: room.shareUrl,
        expiresAt: room.expiresAt,
      });
      router.push(`/games/roulette/${room.roomId}`);
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.status === 409
          ? t("games.create.limitReached")
          : t("games.create.createFailed"),
      );
    }
  };

  return (
    <>
      <TopBar
        breadcrumbs={[
          { label: t("nav.dashboard"), href: "/dashboard" },
          { label: t("games.hub.title"), href: "/games" },
          { label: t("games.hub.roulette.name") },
        ]}
      />
      <div className="p-4 sm:p-6 space-y-6 animate-fade-in">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-text">
            {t("games.create.title")}
          </h1>
          <p className="mt-1 text-text-muted">{t("games.create.subtitle")}</p>
        </div>
        <RouletteConfigForm onSubmit={create} />
      </div>
    </>
  );
}
