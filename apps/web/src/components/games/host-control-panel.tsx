"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Power,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  ActionConfirmDialog,
  Button,
  buttonVariants,
  cn,
} from "@creator-hub/ui";
import type {
  LinkRotatedPayload,
  ParticipantPage,
} from "@creator-hub/live-engine/client";
import { useI18n } from "@/i18n/i18n-provider";
import { useLiveRoom } from "@/hooks/use-live-room";
import { fetchHostToken } from "@/lib/live/api";
import {
  forgetLiveRoom,
  listLiveRooms,
  loadHostToken,
  saveHostToken,
  updateLiveRoom,
} from "@/lib/live/sessions";
import { RouletteWheel } from "@/components/live/roulette-wheel";
import {
  LiveBadge,
  ResultCard,
  SoundToggle,
  ViewerCount,
} from "@/components/live/live-ui";
import { ResultReveal } from "@/components/live/result-reveal";
import { useResultReveal } from "@/hooks/use-result-reveal";
import {
  useRouletteSounds,
  useSpinStartSound,
} from "@/hooks/use-roulette-sounds";

function newCommandId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * The creator's live control panel: the same synchronized wheel the
 * audience sees, the only Spin button that exists, the share link, and the
 * audience. Control rights come from a host token (this tab, or minted
 * again by the API after the JWT check).
 */
export function HostControlPanel({ roomId }: { roomId: string }) {
  const { t, formatNumber } = useI18n();
  const [hostToken, setHostToken] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [accessError, setAccessError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<null | "spin" | "reset" | "rotate" | "end">(
    null,
  );
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const [participants, setParticipants] = useState<ParticipantPage | null>(
    null,
  );

  useEffect(() => {
    const saved = listLiveRooms().find((r) => r.roomId === roomId);
    if (saved) setShareUrl(saved.shareUrl);
    const token = loadHostToken(roomId);
    if (token) {
      setHostToken(token);
      return;
    }
    fetchHostToken(roomId)
      .then((access) => {
        saveHostToken(roomId, access.hostToken);
        setHostToken(access.hostToken);
        setShareUrl(access.shareUrl);
      })
      .catch(() => setAccessError(true));
  }, [roomId]);

  const room = useLiveRoom({ auth: hostToken ? { token: hostToken } : null });
  const state = room.state;
  const serverNow = useMemo(() => () => room.clock.serverNow(), [room.clock]);

  // Sound + the result reveal (hooks before any early return).
  const audio = useRouletteSounds();
  const activeSpin = state?.phase === "SPINNING" ? state.spin : null;
  useSpinStartSound(audio.sounds, activeSpin, serverNow);
  const { reveal, dismiss } = useResultReveal(state);
  useEffect(() => {
    if (reveal) audio.sounds.win();
  }, [reveal, audio.sounds]);

  // Latest joiners for the "Just joined" list (presence batches).
  useEffect(() => {
    if (!room.joins) return;
    setRecent((list) => [...room.joins!.names, ...list].slice(0, 8));
  }, [room.joins]);

  useEffect(() => {
    if (state?.shareUrl) {
      setShareUrl(state.shareUrl);
      updateLiveRoom(roomId, { shareUrl: state.shareUrl });
    }
  }, [state?.shareUrl, roomId]);

  useEffect(() => {
    if (room.status === "ended") forgetLiveRoom(roomId);
  }, [room.status, roomId]);

  const run = async (
    kind: "spin" | "reset" | "rotate" | "end",
    command: Parameters<typeof room.command>[0],
  ) => {
    setBusy(kind);
    const ack = await room.command(command);
    setBusy(null);
    return ack;
  };

  const spin = () => {
    audio.unlock(); // the Spin click is the gesture browsers need for audio
    return run("spin", { type: "spin", commandId: newCommandId() });
  };
  const reset = () =>
    run("reset", { type: "reset", commandId: newCommandId() });
  const rotate = async () => {
    const ack = await run("rotate", {
      type: "rotate_link",
      commandId: newCommandId(),
    });
    if (ack.ok) {
      setShareUrl((ack.value as LinkRotatedPayload).shareUrl);
      toast.success(t("games.host.rotated"));
    }
  };
  const end = async () => {
    await run("end", { type: "close", commandId: newCommandId() });
    setConfirmEnd(false);
  };
  const loadParticipants = async () => {
    const ack = await room.command({ type: "list_participants", limit: 50 });
    if (ack.ok) setParticipants(ack.value as ParticipantPage);
  };
  const copy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard?.writeText(shareUrl).catch(() => undefined);
    setCopied(true);
    toast.success(t("games.host.copied"));
    setTimeout(() => setCopied(false), 2000);
  };

  if (accessError || room.status === "failed") {
    return <PanelMessage text={t("games.host.notYours")} />;
  }
  if (room.status === "ended") {
    return <PanelMessage text={t("games.host.ended")} />;
  }
  if (!state || !state.config) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center gap-2 text-text-muted">
        <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden />
        {t("games.host.connecting")}
      </div>
    );
  }

  const spinning = state.phase === "SPINNING";
  const title = state.config.title || t("games.hub.roulette.name");

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold text-text sm:text-2xl">{title}</h1>
        <LiveBadge label={t("games.host.live")} />
        <ViewerCount count={state.viewers} />
        <SoundToggle
          muted={audio.muted}
          unlocked={audio.unlocked}
          onToggle={audio.toggleMuted}
          onUnlock={audio.unlock}
        />
        {room.status === "reconnecting" && (
          <span className="inline-flex items-center gap-1.5 text-xs text-warning">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            {t("games.host.reconnecting")}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* Stage */}
        <section className="relative overflow-hidden rounded-2xl border border-border bg-surface p-5 sm:p-6">
          <div
            aria-hidden
            className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-primary/15 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-24 -right-24 h-72 w-72 rounded-full bg-[#8b5cf6]/10 blur-3xl"
          />
          {/* Wheel, result and the Spin button fit one laptop screen (900px). */}
          <div className="relative flex flex-col items-center gap-4">
            <div className="w-full max-w-[min(460px,calc(100dvh-22rem))] min-w-[240px]">
              <RouletteWheel
                config={state.config}
                rotation={state.rotation}
                spin={spinning ? state.spin : null}
                serverNow={serverNow}
                highlightIndex={
                  state.phase === "RESULT"
                    ? (state.lastResult?.winningIndex ?? null)
                    : null
                }
                onTick={audio.sounds.tick}
                celebrate={reveal !== null}
                ariaLabel={title}
              />
            </div>

            <div
              className="flex min-h-16 w-full max-w-md items-center justify-center"
              aria-live="polite"
            >
              {state.phase === "RESULT" && state.lastResult ? (
                <ResultCard
                  result={state.lastResult}
                  spinNumber={state.spinCount}
                  mode={state.config.mode}
                  className="w-full"
                />
              ) : spinning ? (
                <p className="text-2xl font-extrabold text-primary animate-pulse">
                  {t("games.host.spinning")}
                </p>
              ) : (
                <p className="text-sm text-text-dim">
                  {t("games.host.noResult")}
                </p>
              )}
            </div>

            <div className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
              <Button
                size="lg"
                variant="glow"
                className="h-14 flex-1 gap-2 text-lg font-bold"
                onClick={spin}
                disabled={spinning || busy !== null || room.status !== "live"}
                isLoading={busy === "spin"}
              >
                <Sparkles className="h-5 w-5" aria-hidden />
                {spinning ? t("games.host.spinning") : t("games.host.spin")}
              </Button>
              {state.phase === "RESULT" && (
                <Button
                  size="lg"
                  variant="secondary"
                  className="h-14 gap-2"
                  onClick={reset}
                  disabled={busy !== null}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden />
                  {t("games.host.newRound")}
                </Button>
              )}
            </div>
          </div>
          {reveal && (
            <ResultReveal
              key={reveal.spinId}
              result={reveal}
              mode={state.config.mode}
              spinNumber={state.spinCount}
              variant="contained"
              onDone={dismiss}
            />
          )}
        </section>

        {/* Side column */}
        <div className="space-y-4">
          <section className="rounded-xl border border-primary/30 bg-surface p-4 shadow-lg shadow-primary/5">
            <h2 className="font-semibold text-text">
              {t("games.host.shareTitle")}
            </h2>
            <p className="mt-1 text-xs text-text-muted">
              {t("games.host.shareHint")}
            </p>
            <div className="mt-3 flex gap-2">
              <input
                readOnly
                value={shareUrl ?? ""}
                onFocus={(e) => e.currentTarget.select()}
                aria-label={t("games.host.shareTitle")}
                className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface-elevated px-3 font-mono text-xs text-text-muted"
              />
              <Button onClick={copy} className="gap-1.5" disabled={!shareUrl}>
                {copied ? (
                  <Check className="h-4 w-4" aria-hidden />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden />
                )}
                {t("games.host.copy")}
              </Button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href={shareUrl ?? "#"}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ variant: "secondary", size: "sm" }),
                  "gap-1.5",
                )}
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                {t("games.host.openViewer")}
              </a>
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5"
                onClick={rotate}
                isLoading={busy === "rotate"}
                title={t("games.host.rotateHint")}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                {t("games.host.rotate")}
              </Button>
            </div>
            <p className="mt-3 text-xs text-text-dim">
              {t("games.host.obsHint")}
            </p>
          </section>

          <section className="grid grid-cols-3 gap-3">
            {[
              {
                label: t("games.host.peak"),
                value: formatNumber(state.viewers),
              },
              {
                label: t("games.host.spins"),
                value: formatNumber(state.spinCount),
              },
              {
                label: t("games.create.slotsLabel"),
                value: formatNumber(state.config.segments.length),
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-border bg-surface p-3 text-center"
              >
                <p className="text-xl font-bold tabular-nums text-text">
                  {stat.value}
                </p>
                <p className="text-[11px] uppercase tracking-wider text-text-dim">
                  {stat.label}
                </p>
              </div>
            ))}
          </section>

          <section className="rounded-xl border border-border bg-surface p-4">
            <h2 className="text-sm font-semibold text-text">
              {t("games.host.recentJoins")}
            </h2>
            {recent.length === 0 ? (
              <p className="mt-2 text-xs text-text-dim">
                {t("games.host.nobodyYet")}
              </p>
            ) : (
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {recent.map((name, i) => (
                  <li
                    key={`${name}-${i}`}
                    className="rounded-full border border-border bg-surface-elevated px-2.5 py-1 text-xs text-text-muted animate-fade-in"
                  >
                    {name}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 border-t border-border pt-3">
              {participants ? (
                <>
                  <p className="mb-2 text-xs font-medium text-text-muted">
                    {t("games.host.participants")} (
                    {formatNumber(participants.total)})
                  </p>
                  <ul className="max-h-48 space-y-1 overflow-y-auto pr-1">
                    {participants.items.map((p) => (
                      <li
                        key={p.viewerId}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="truncate text-text">{p.name}</span>
                        <span
                          className={
                            p.online ? "text-secondary" : "text-text-dim"
                          }
                        >
                          {p.online
                            ? t("games.host.online")
                            : t("games.host.offline")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-1.5"
                  onClick={loadParticipants}
                >
                  <Users className="h-3.5 w-3.5" aria-hidden />
                  {t("games.host.loadParticipants")}
                </Button>
              )}
            </div>
          </section>

          <Button
            variant="outline"
            className="w-full gap-2 text-error hover:text-error"
            onClick={() => setConfirmEnd(true)}
          >
            <Power className="h-4 w-4" aria-hidden />
            {t("games.host.end")}
          </Button>
        </div>
      </div>

      <ActionConfirmDialog
        isOpen={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        onConfirm={end}
        title={t("games.host.endConfirmTitle")}
        description={t("games.host.endConfirmBody")}
        confirmLabel={t("games.host.endConfirm")}
        cancelLabel={t("games.host.cancel")}
        isLoading={busy === "end"}
      />
    </div>
  );
}

function PanelMessage({ text }: { text: string }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-center">
      <p className="text-text-muted">{text}</p>
      <Link href="/games" className={buttonVariants({ variant: "secondary" })}>
        {t("games.host.backToGames")}
      </Link>
    </div>
  );
}
