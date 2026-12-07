"use client";

import { useParams } from "next/navigation";
import { TopBar } from "@/components/layout/top-bar";
import { HostControlPanel } from "@/components/games/host-control-panel";
import { useI18n } from "@/i18n/i18n-provider";

/** Games → Roulette → the creator's live control panel. */
export default function RouletteHostPage() {
  const { t } = useI18n();
  const { roomId } = useParams<{ roomId: string }>();

  return (
    <>
      <TopBar
        breadcrumbs={[
          { label: t("nav.dashboard"), href: "/dashboard" },
          { label: t("games.hub.title"), href: "/games" },
          { label: t("games.hub.roulette.name") },
        ]}
      />
      <div className="p-4 sm:p-6 animate-fade-in">
        <HostControlPanel roomId={roomId} />
      </div>
    </>
  );
}
