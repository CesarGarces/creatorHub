import type { Metadata } from "next";
import { getRequestLocale } from "@/i18n/server";
import { translate } from "@/i18n/translate";
import { LiveGuestView } from "@/components/live/guest-view";

/**
 * Live roulette — guest view (ARCHITECTURE.md §14j). Public and full
 * screen: outside the (authed) shell, no platform navigation. The share
 * link's token lives in the URL fragment (`#t=…`), which never reaches the
 * server, so this page renders nothing room-specific on the server.
 */
export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  return {
    title: `${translate(locale, "games.hub.roulette.name")} · ${translate(locale, "common.appName")}`,
    // Private links: never indexed, never previewed with the token.
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function LiveRoomPage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  const { roomId } = await params;
  return <LiveGuestView roomId={roomId} />;
}
