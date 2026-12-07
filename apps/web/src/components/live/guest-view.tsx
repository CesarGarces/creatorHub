"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Lock,
  PartyPopper,
  WifiOff,
} from "lucide-react";
import { Button, cn } from "@creator-hub/ui";
import {
  PARTICIPANT_NAME_LIMITS,
  reconnectDelay,
  validateParticipantName,
  WHEEL_PALETTE,
  type ClientRoomState,
  type LiveHandshakeAuth,
} from "@creator-hub/live-engine/client";
import { useI18n } from "@/i18n/i18n-provider";
import type { TranslationKey } from "@/i18n/translate";
import {
  useLiveRoom,
  type JoinTicker as JoinTickerData,
} from "@/hooks/use-live-room";
import { peekRoulette, type RoulettePreview } from "@/lib/live/api";
import {
  clearViewerToken,
  joinTokenFromHash,
  loadViewerToken,
  saveViewerToken,
} from "@/lib/live/sessions";
import { useResultReveal } from "@/hooks/use-result-reveal";
import {
  useRouletteSounds,
  useSpinStartSound,
  type UseRouletteSounds,
} from "@/hooks/use-roulette-sounds";
import { RouletteWheel } from "./roulette-wheel";
import { ResultReveal } from "./result-reveal";
import {
  HostAvatar,
  JoinTicker,
  LiveBadge,
  ResultCard,
  SoundToggle,
  ViewerCount,
} from "./live-ui";

const NAME_ERRORS = new Set(["INVALID_NAME", "NAME_RESERVED"]);
const RETRYABLE_PEEK = new Set(["RATE_LIMITED", "OVERLOADED", "generic"]);

/** Decorative wheel behind the invite card (the real one comes on join). */
const DECOR = {
  mode: "text" as const,
  segments: WHEEL_PALETTE.map((color, i) => ({
    id: `d${i}`,
    label: "",
    color,
  })),
};

// ─── Stage: full screen, platform look, no app navigation ─────────────

function LiveStage({
  children,
  right,
  banner,
}: {
  children: React.ReactNode;
  right?: React.ReactNode;
  banner?: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-bg text-text">
      {/* Brand glow (same cyan/violet as the Creator Hub artwork) */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-40 -top-40 h-[38rem] w-[38rem] rounded-full bg-primary/20 blur-[120px]" />
        <div className="absolute -bottom-48 -right-32 h-[40rem] w-[40rem] rounded-full bg-[#8b5cf6]/15 blur-[140px]" />
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage: "radial-gradient(#f1f5f9 1px, transparent 1px)",
            backgroundSize: "28px 28px",
            maskImage:
              "radial-gradient(ellipse at center, black 30%, transparent 75%)",
          }}
        />
      </div>

      <header className="relative z-10 flex h-16 shrink-0 items-center justify-between gap-3 px-4 pt-[env(safe-area-inset-top)] sm:px-8">
        <a href="/" aria-label={t("common.appName")}>
          <img src="/isologo_white.png" alt="" className="h-7 w-auto sm:h-8" />
        </a>
        <div className="flex items-center gap-2">{right}</div>
      </header>
      {banner}

      <main className="relative z-10 flex flex-1 flex-col">{children}</main>

      <footer className="relative z-10 flex items-center justify-center gap-2 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 text-xs text-text-dim">
        <span>{t("games.live.poweredBy")}</span>
        <a href="/" className="opacity-80 transition-opacity hover:opacity-100">
          <img
            src="/isologo_white.png"
            alt={t("common.appName")}
            className="h-4 w-auto"
          />
        </a>
      </footer>
    </div>
  );
}

function CenterCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-8">
      <div
        className={cn(
          "glass w-full max-w-md rounded-3xl border border-border p-6 shadow-2xl shadow-black/40 animate-scale-in sm:p-8",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

function MessageScreen({
  icon,
  title,
  message,
  cta,
}: {
  icon: React.ReactNode;
  title: string;
  message: string;
  cta?: { label: string; href: string };
}) {
  return (
    <LiveStage>
      <CenterCard className="text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-elevated text-primary">
          {icon}
        </div>
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="mt-2 text-sm text-text-muted">{message}</p>
        {cta && (
          <a
            href={cta.href}
            className="mt-6 inline-flex h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/20 transition-colors hover:bg-primary-hover"
          >
            {cta.label}
          </a>
        )}
      </CenterCard>
    </LiveStage>
  );
}

// ─── Invite (lobby door): who invited you + your name ─────────────────

function InviteScreen({
  preview,
  initialName,
  errorKey,
  busy,
  onJoin,
}: {
  preview: RoulettePreview | null;
  initialName: string;
  errorKey: TranslationKey | null;
  busy: boolean;
  onJoin: (name: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const [localError, setLocalError] = useState<TranslationKey | null>(null);
  const hostName = preview?.host.displayName ?? "";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateParticipantName(name, {
      reserved: hostName ? [hostName] : [],
    });
    if (!check.ok) {
      setLocalError(`games.live.errors.${check.code}` as TranslationKey);
      return;
    }
    setLocalError(null);
    onJoin(check.value);
  };
  const shownError = localError ?? errorKey;

  return (
    <LiveStage
      right={
        preview && (
          <>
            {preview.phase !== "CLOSED" && (
              <LiveBadge label={t("games.live.live")} />
            )}
            <ViewerCount
              count={preview.viewers}
              className="hidden sm:inline-flex"
            />
          </>
        )
      }
    >
      <div className="relative flex flex-1 items-center justify-center">
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 w-[min(115vw,56rem)] -translate-x-1/2 -translate-y-1/2 opacity-25 blur-[2px]"
        >
          <RouletteWheel config={DECOR} idle />
        </div>
        <CenterCard className="relative">
          {preview ? (
            <div className="flex flex-col items-center text-center">
              <HostAvatar
                name={hostName}
                avatarUrl={preview.host.avatarUrl}
                size="lg"
                online={preview.host.online}
              />
              <p className="mt-4 text-sm text-text-muted">
                {t("games.live.invitedBy", { name: hostName })}
              </p>
              <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">
                {preview.title || t("games.hub.roulette.name")}
              </h1>
              <p className="mt-2 text-xs text-text-dim">
                {t("games.create.slotCount", { count: preview.segmentCount })} ·{" "}
                {t("games.live.watching", { count: preview.viewers })}
              </p>
            </div>
          ) : (
            <div className="flex justify-center py-6">
              <Loader2
                className="h-6 w-6 animate-spin text-primary"
                aria-hidden
              />
            </div>
          )}

          <form onSubmit={submit} className="mt-6 space-y-3" noValidate>
            <label
              htmlFor="live-name"
              className="block text-sm font-medium text-text"
            >
              {t("games.live.nameLabel")}
            </label>
            <input
              id="live-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={PARTICIPANT_NAME_LIMITS.MAX_LENGTH * 2}
              autoComplete="nickname"
              autoFocus
              placeholder={t("games.live.namePlaceholder")}
              aria-invalid={shownError ? true : undefined}
              aria-describedby={shownError ? "live-name-error" : undefined}
              className={cn(
                "h-12 w-full rounded-xl border bg-surface-elevated px-4 text-base text-text placeholder:text-text-dim focus:outline-none focus:ring-2 focus:ring-primary",
                shownError ? "border-error" : "border-border",
              )}
            />
            {shownError && (
              <p
                id="live-name-error"
                role="alert"
                className="text-sm text-error"
              >
                {t(shownError)}
              </p>
            )}
            <Button
              type="submit"
              size="lg"
              className="w-full"
              isLoading={busy}
              disabled={!preview}
            >
              {busy ? t("games.live.joining") : t("games.live.join")}
            </Button>
          </form>
          {hostName && (
            <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs text-text-dim">
              <Lock className="h-3 w-3" aria-hidden />
              {t("games.live.noAccount", { name: hostName })}
            </p>
          )}
        </CenterCard>
      </div>
    </LiveStage>
  );
}

// ─── Room: the lobby (waiting) and the game (spinning / result) ───────

/** "Roulette created by **Ibai**" — the name in bold wherever a language puts it. */
function Attribution({ name }: { name: string }) {
  const { t } = useI18n();
  const MARK = "\u0000";
  const [before, after = ""] = t("games.live.createdBy", { name: MARK }).split(
    MARK,
  );
  return (
    <>
      {before}
      <span className="font-semibold text-text">{name}</span>
      {after}
    </>
  );
}

function StatusLine({ state }: { state: ClientRoomState }) {
  const { t } = useI18n();
  const host = state.host.displayName;
  if (state.phase === "SPINNING") {
    return (
      <p className="text-2xl font-extrabold tracking-tight text-primary animate-pulse sm:text-3xl">
        {t("games.live.spinning")}
      </p>
    );
  }
  if (state.phase === "RESULT" && state.lastResult && state.config) {
    return (
      <ResultCard
        result={state.lastResult}
        spinNumber={state.spinCount}
        mode={state.config.mode}
        className="w-full"
      />
    );
  }
  return (
    <p className="flex items-center gap-2 text-base font-medium text-text-muted sm:text-lg">
      <span
        aria-hidden
        className={cn(
          "h-2 w-2 rounded-full animate-live-dot",
          state.host.online ? "bg-secondary" : "bg-warning",
        )}
      />
      {state.host.online
        ? t("games.live.waiting", { name: host })
        : t("games.live.hostOffline", { name: host })}
    </p>
  );
}

function RoomView({
  state,
  serverNow,
  joins,
  reconnecting,
  audio,
}: {
  state: ClientRoomState;
  serverNow: () => number;
  joins: JoinTickerData | null;
  reconnecting: boolean;
  audio: UseRouletteSounds;
}) {
  const { t } = useI18n();
  const { sounds } = audio;
  const spinning = state.phase === "SPINNING" ? state.spin : null;
  useSpinStartSound(sounds, spinning, serverNow);
  const { reveal, dismiss } = useResultReveal(state);
  useEffect(() => {
    if (reveal) sounds.win();
  }, [reveal, sounds]);
  const config = state.config;
  const title = config?.title || t("games.hub.roulette.name");
  const highlight =
    state.phase === "RESULT" ? (state.lastResult?.winningIndex ?? null) : null;

  useEffect(() => {
    document.title = `${title} · ${t("common.appName")}`;
  }, [title, t]);

  return (
    <LiveStage
      right={
        <>
          <SoundToggle
            muted={audio.muted}
            unlocked={audio.unlocked}
            onToggle={audio.toggleMuted}
            onUnlock={audio.unlock}
          />
          <LiveBadge label={t("games.live.live")} />
          <ViewerCount count={state.viewers} />
        </>
      }
      banner={
        reconnecting && (
          <div
            role="status"
            className="relative z-20 mx-auto mb-2 flex items-center gap-2 rounded-full border border-warning/40 bg-warning/15 px-4 py-1.5 text-xs font-medium text-warning"
          >
            <WifiOff className="h-3.5 w-3.5" aria-hidden />
            {t("games.live.reconnecting")}
          </div>
        )
      }
    >
      <div className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 items-center gap-6 px-4 pb-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10 lg:px-8">
        {/* Wheel */}
        <div className="relative flex flex-col items-center">
          <div className="absolute -top-1 left-1/2 z-10 -translate-x-1/2">
            <JoinTicker joins={joins} />
          </div>
          <div className="w-[min(92vw,calc(100dvh-15rem))] max-w-[46rem] pt-8 lg:w-[min(100%,calc(100dvh-9rem))]">
            {config && (
              <RouletteWheel
                config={config}
                rotation={state.rotation}
                spin={spinning}
                serverNow={serverNow}
                highlightIndex={highlight}
                onTick={sounds.tick}
                celebrate={reveal !== null}
                ariaLabel={t("games.create.slotCount", {
                  count: config.segments.length,
                })}
              />
            )}
          </div>
        </div>

        {/* Side panel: title, attribution, live status */}
        <aside className="flex flex-col items-center gap-5 text-center lg:items-start lg:text-left">
          <div className="space-y-2">
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
              {title}
            </h1>
            <div className="flex items-center justify-center gap-2.5 lg:justify-start">
              <HostAvatar
                name={state.host.displayName}
                avatarUrl={state.host.avatarUrl}
                size="sm"
                online={state.host.online}
              />
              <p className="text-sm text-text-muted">
                <Attribution name={state.host.displayName} />
              </p>
            </div>
          </div>

          <div
            className="flex min-h-24 w-full items-center justify-center lg:justify-start"
            aria-live="polite"
          >
            <StatusLine state={state} />
          </div>

          {state.you.name && (
            <p className="rounded-full border border-border bg-surface/70 px-3 py-1.5 text-xs text-text-muted backdrop-blur">
              {t("games.live.youAre", { name: state.you.name })}
            </p>
          )}
        </aside>
      </div>
      {reveal && config && (
        <ResultReveal
          key={reveal.spinId}
          result={reveal}
          mode={config.mode}
          spinNumber={state.spinCount}
          onDone={dismiss}
        />
      )}
    </LiveStage>
  );
}

// ─── Page controller ───────────────────────────────────────────────────

/**
 * Guest view of a live roulette (`/live/[roomId]#t=<token>`), full screen,
 * outside the app shell. No account: a name, then read-only — only the
 * host controls the wheel (the server enforces it; this page has no
 * controls at all).
 */
export function LiveGuestView({ roomId }: { roomId: string }) {
  const { t } = useI18n();
  const [joinToken, setJoinToken] = useState<string | null | undefined>(
    undefined,
  );
  const [preview, setPreview] = useState<RoulettePreview | null>(null);
  const [peekError, setPeekError] = useState<string | null>(null);
  const [auth, setAuth] = useState<LiveHandshakeAuth | null>(null);
  const [lastName, setLastName] = useState("");

  // Read the link once: #t=<join token> + any saved identity for this room.
  useEffect(() => {
    const token = joinTokenFromHash(window.location.hash);
    setJoinToken(token);
    const saved = loadViewerToken(roomId);
    if (saved) setAuth({ viewerToken: saved, ...(token ? { token } : {}) });
  }, [roomId]);

  const [peekAttempt, setPeekAttempt] = useState(0);
  useEffect(() => {
    if (!joinToken || auth) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    void peekRoulette(joinToken).then((r) => {
      if (cancelled) return;
      if (r.ok) {
        setPreview(r.preview);
        setPeekError(null);
      } else if (RETRYABLE_PEEK.has(r.code)) {
        // Busy or offline: try again (jittered), the form stays usable.
        retry = setTimeout(
          () => setPeekAttempt((n) => n + 1),
          reconnectDelay(peekAttempt + 1),
        );
      } else {
        setPeekError(r.code);
      }
    });
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [joinToken, auth, peekAttempt]);

  const room = useLiveRoom({
    auth,
    onViewerToken: (token) => saveViewerToken(roomId, token),
  });
  const audio = useRouletteSounds();

  // A refused name sends the guest back to the form; a dead saved identity
  // is forgotten (the link + a name still work).
  const nameError =
    room.error && NAME_ERRORS.has(room.error.code) ? room.error.code : null;
  useEffect(() => {
    if (!nameError || !auth) return;
    if (auth.viewerToken) clearViewerToken(roomId);
    setAuth(null);
  }, [nameError, auth, roomId]);

  const serverNow = useMemo(() => () => room.clock.serverNow(), [room.clock]);

  if (joinToken === undefined) return <LiveStage>{null}</LiveStage>;

  // Ended (by the host, or the time limit).
  if (
    room.status === "ended" ||
    room.state?.phase === "CLOSED" ||
    peekError === "ROOM_CLOSED"
  ) {
    const expired = room.state?.closedReason === "expired";
    return (
      <MessageScreen
        icon={<PartyPopper className="h-7 w-7" aria-hidden />}
        title={t("games.live.closed.title")}
        message={
          expired
            ? t("games.live.closed.expired")
            : t("games.live.closed.description", {
                name:
                  room.state?.host.displayName ??
                  preview?.host.displayName ??
                  "",
              })
        }
        cta={{
          label: t("games.live.closed.cta"),
          href: "/register?ref=live_roulette",
        }}
      />
    );
  }

  // Unusable link / refused for good.
  const fatal =
    (!joinToken && !auth ? "INVALID_TOKEN" : null) ??
    (room.kicked === "replaced" ? "replaced" : null) ??
    (room.kicked === "policy_violation" ? "policy" : null) ??
    (room.status === "failed" && !nameError
      ? (room.error?.code ?? "generic")
      : null) ??
    (!auth && peekError ? peekError : null);
  if (fatal) {
    const known = [
      "INVALID_TOKEN",
      "TOKEN_EXPIRED",
      "LINK_REVOKED",
      "ROOM_NOT_FOUND",
      "ROOM_FULL",
      "replaced",
      "policy",
    ];
    return (
      <MessageScreen
        icon={<AlertTriangle className="h-7 w-7" aria-hidden />}
        title={t("games.live.errors.title")}
        message={t(
          `games.live.errors.${known.includes(fatal) ? fatal : "generic"}` as TranslationKey,
        )}
        cta={{
          label: t("games.live.closed.cta"),
          href: "/register?ref=live_roulette",
        }}
      />
    );
  }

  if (room.state) {
    return (
      <RoomView
        state={room.state}
        serverNow={serverNow}
        joins={room.joins}
        reconnecting={room.status === "reconnecting"}
        audio={audio}
      />
    );
  }

  const connecting = auth !== null && !nameError;
  return (
    <InviteScreen
      preview={preview}
      initialName={lastName}
      busy={connecting}
      errorKey={
        nameError ? (`games.live.errors.${nameError}` as TranslationKey) : null
      }
      onJoin={(name) => {
        audio.unlock(); // the Join click is the gesture browsers need
        setLastName(name);
        if (joinToken) setAuth({ token: joinToken, name });
      }}
    />
  );
}
