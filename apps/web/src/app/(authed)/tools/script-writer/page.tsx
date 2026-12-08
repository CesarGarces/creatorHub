"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { TopBar } from "@/components/layout/top-bar";
import { useCreditsStore } from "@/store/credits.store";
import { cn } from "@creator-hub/ui";
import {
  ModelSettingsPanel,
  SCRIPT_WRITER_DEFAULT_SETTINGS,
  type ModelSettings,
} from "@/components/chat/model-settings-panel";
import { VoiceButton, useVoiceButton } from "@/components/voice-button";
import { Markdown } from "@/components/markdown";
import {
  useScriptWriterStore,
  type ScriptMessage,
} from "@/store/script-writer.store";
import { useI18n } from "@/i18n/i18n-provider";
import { useToolQueryParams } from "@/hooks/use-tool-query-params";
import { useIsDesktop } from "@/hooks/use-media-query";
import { History, Plus } from "lucide-react";
import type { TranslationKey } from "@/i18n/translate";

const PLATFORMS = ["youtube-long", "youtube-short", "tiktok", "reels"] as const;

const TONES = [
  "emotional",
  "controversial",
  "analytical",
  "comedic",
  "direct",
] as const;

const HOOK_TYPES = [
  "mystery",
  "shocking-data",
  "rhetorical-question",
  "contradiction",
] as const;

const SUGGESTION_KEYS: TranslationKey[] = [
  "scriptWriter.suggestions.ai",
  "scriptWriter.suggestions.anime",
  "scriptWriter.suggestions.habits",
  "scriptWriter.suggestions.remote",
];

const PLATFORM_ICONS: Record<string, string> = {
  "youtube-long": "YT",
  "youtube-short": "YS",
  tiktok: "TT",
  reels: "IG",
  shorts: "YS",
};

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export default function ScriptWriterPage() {
  const { t, formatRelativeTime, formatDate: formatLocaleDate } = useI18n();

  // Relative time for the last week, then a locale-formatted date.
  const formatDate = (dateStr: string): string => {
    const diffDays = (Date.now() - new Date(dateStr).getTime()) / 86_400_000;
    return diffDays < 7
      ? formatRelativeTime(dateStr)
      : formatLocaleDate(dateStr, { dateStyle: "short" });
  };

  const {
    messages,
    scripts,
    isGenerating,
    config,
    showSidebar,
    sendMessage,
    fetchScripts,
    selectScript,
    deleteScript,
    setConfig,
    toggleSidebar,
    clearChat,
  } = useScriptWriterStore();

  const [input, setInput] = useState("");
  const [settings, setSettings] = useState<ModelSettings>(
    SCRIPT_WRITER_DEFAULT_SETTINGS,
  );
  const [showSettings, setShowSettings] = useState(false);
  const [showScriptConfig, setShowScriptConfig] = useState(false);
  // Below lg the history is an overlay drawer with its own (closed by
  // default) state; the store's `showSidebar` keeps driving the docked panel.
  const isDesktop = useIsDesktop();
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const historyVisible = isDesktop ? showSidebar : mobileHistoryOpen;
  const toggleHistory = () =>
    isDesktop ? toggleSidebar() : setMobileHistoryOpen((v) => !v);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const { fetchBalance } = useCreditsStore();

  const committedTextRef = useRef("");

  const voice = useVoiceButton({
    language: "en",
    onPartialTranscript: (text, isFinal) => {
      if (isFinal) {
        committedTextRef.current =
          (committedTextRef.current ? committedTextRef.current + " " : "") +
          text;
        setInput(committedTextRef.current);
      } else {
        setInput(committedTextRef.current + text);
      }
    },
  });

  useEffect(() => {
    fetchBalance();
    fetchScripts();
  }, [fetchBalance, fetchScripts]);

  // Links from other tools (e.g. a Content Planner step) prefill the input.
  // The user reviews it and sends it themselves — nothing is charged until then.
  const promptFromUrl = useToolQueryParams();
  useEffect(() => {
    if (promptFromUrl) {
      committedTextRef.current = promptFromUrl;
      setInput(promptFromUrl);
    }
  }, [promptFromUrl]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = useCallback(
    (text?: string) => {
      const message = text || input;
      if (!message.trim() || isGenerating) return;
      committedTextRef.current = "";
      setInput("");
      sendMessage(message, settings);
    },
    [input, isGenerating, sendMessage, settings],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  return (
    <>
      <TopBar
        breadcrumbs={[
          { label: t("nav.dashboard"), href: "/dashboard" },
          { label: t("toolCatalog.script-writer.name") },
        ]}
        actions={
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={toggleHistory}
              aria-label={
                historyVisible
                  ? t("scriptWriter.hideHistory")
                  : t("scriptWriter.showHistory")
              }
              aria-expanded={historyVisible}
              className="flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-2 text-sm text-text-muted hover:text-text transition-colors pointer-coarse:h-11 pointer-coarse:min-w-11 sm:h-auto sm:px-3 sm:py-1.5"
            >
              <History className="h-4 w-4 sm:hidden" aria-hidden="true" />
              <span className="hidden sm:inline">
                {historyVisible
                  ? t("scriptWriter.hideHistory")
                  : t("scriptWriter.showHistory")}
              </span>
            </button>
            <button
              onClick={() => {
                clearChat();
                setInput("");
              }}
              aria-label={t("scriptWriter.newScript")}
              className="flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-2 text-sm text-text-muted hover:text-text transition-colors pointer-coarse:h-11 pointer-coarse:min-w-11 sm:h-auto sm:px-3 sm:py-1.5"
            >
              <Plus className="h-4 w-4 sm:hidden" aria-hidden="true" />
              <span className="hidden sm:inline">
                {t("scriptWriter.newScript")}
              </span>
            </button>
          </div>
        }
      />
      <div className="relative flex h-[calc(100dvh-3.5rem)]">
        {/* History: docked from lg, an overlay drawer below. */}
        {historyVisible && !isDesktop && (
          <div
            aria-hidden="true"
            className="absolute inset-0 z-20 bg-black/50 lg:hidden"
            onClick={() => setMobileHistoryOpen(false)}
          />
        )}
        {historyVisible && (
          <div className="absolute inset-y-0 left-0 z-30 flex w-[85%] max-w-xs flex-col border-r border-border bg-surface shadow-2xl lg:static lg:z-auto lg:w-72 lg:max-w-none lg:shadow-none">
            <div className="p-3 border-b border-border">
              <h3 className="text-sm font-medium text-text">
                {t("scriptWriter.scriptHistory")}
              </h3>
            </div>
            <div className="flex-1 overflow-y-auto">
              {scripts.length === 0 ? (
                <div className="p-4 text-center text-text-muted text-sm">
                  {t("scriptWriter.noScripts")}
                </div>
              ) : (
                scripts.map((script) => (
                  <div
                    key={script.id}
                    className={cn(
                      "group flex items-center gap-2 px-3 py-2.5 cursor-pointer border-b border-border/50 hover:bg-surface-elevated transition-colors",
                    )}
                    onClick={() => {
                      selectScript(script.id);
                      if (!isDesktop) setMobileHistoryOpen(false);
                    }}
                  >
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded bg-primary/10 text-primary text-[10px] font-bold flex-shrink-0">
                      {PLATFORM_ICONS[script.platform] || "SC"}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-text truncate">
                        {script.title || script.topic}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        {script.estimatedDuration && (
                          <span className="text-[10px] text-text-muted">
                            ~{formatDuration(script.estimatedDuration)}
                          </span>
                        )}
                        <span className="text-[10px] text-text-dim">
                          {formatDate(script.createdAt)}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteScript(script.id);
                      }}
                      aria-label={t("scriptWriter.deleteScript")}
                      title={t("scriptWriter.deleteScript")}
                      className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 pointer-coarse:p-2.5 text-text-muted hover:text-red-400 transition-all p-1"
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                      </svg>
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Main Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Model Settings Panel */}
          {showSettings && (
            <ModelSettingsPanel
              settings={settings}
              onUpdate={(partial) =>
                setSettings((prev) => ({ ...prev, ...partial }))
              }
              onClose={() => setShowSettings(false)}
            />
          )}

          {/* Script Config Panel */}
          {showScriptConfig && (
            <div className="border-b border-border bg-surface-elevated/50">
              <div className="max-w-3xl mx-auto px-4 py-4 sm:px-6">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="text-text-dim"
                    >
                      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                      <polyline points="14 2 14 8 20 8" />
                      <line x1="16" x2="8" y1="13" y2="13" />
                      <line x1="16" x2="8" y1="17" y2="17" />
                      <line x1="10" x2="8" y1="9" y2="9" />
                    </svg>
                    <span className="text-xs font-semibold uppercase tracking-wider text-text-dim">
                      {t("scriptWriter.scriptConfiguration")}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowScriptConfig(false)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-text-dim hover:text-text hover:bg-surface transition-all cursor-pointer"
                    aria-label={t("scriptWriter.closeConfig")}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <line x1="18" x2="6" y1="6" y2="18" />
                      <line x1="6" x2="18" y1="6" y2="18" />
                    </svg>
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-text-dim mb-1.5">
                      {t("scriptWriter.platform")}
                    </label>
                    <select
                      value={config.platform}
                      onChange={(e) => setConfig({ platform: e.target.value })}
                      className="w-full rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm text-text outline-none focus:border-primary transition-colors"
                    >
                      {PLATFORMS.map((p) => (
                        <option key={p} value={p}>
                          {t(`scriptWriter.platforms.${p}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-text-dim mb-1.5">
                      {t("scriptWriter.tone")}
                    </label>
                    <select
                      value={config.tone}
                      onChange={(e) => setConfig({ tone: e.target.value })}
                      className="w-full rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm text-text outline-none focus:border-primary transition-colors"
                    >
                      {TONES.map((tone) => (
                        <option key={tone} value={tone}>
                          {t(`scriptWriter.tones.${tone}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-text-dim mb-1.5">
                      {t("scriptWriter.hook")}
                    </label>
                    <select
                      value={config.hookType}
                      onChange={(e) => setConfig({ hookType: e.target.value })}
                      className="w-full rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm text-text outline-none focus:border-primary transition-colors"
                    >
                      {HOOK_TYPES.map((h) => (
                        <option key={h} value={h}>
                          {t(`scriptWriter.hooks.${h}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-text-dim mb-1.5">
                      {t("scriptWriter.durationSec")}
                    </label>
                    <input
                      type="number"
                      min={15}
                      max={900}
                      value={config.targetDuration}
                      onChange={(e) =>
                        setConfig({
                          targetDuration: parseInt(e.target.value) || 300,
                        })
                      }
                      className="w-full rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm text-text outline-none focus:border-primary transition-colors"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Messages */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-6">
            {messages.length === 0 && (
              <div className="max-w-3xl mx-auto text-center py-12">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 mx-auto mb-4">
                  <svg
                    width="32"
                    height="32"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="text-primary"
                  >
                    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                    <path d="m15 5 4 4" />
                  </svg>
                </div>
                <h2 className="text-xl font-semibold text-text mb-2">
                  {t("scriptWriter.emptyTitle")}
                </h2>
                <p className="text-text-muted mb-8">
                  {t("scriptWriter.emptyDescription")}
                </p>
              </div>
            )}

            {messages.map((msg) => (
              <MessageBubble key={msg.id} message={msg} />
            ))}

            {isGenerating &&
              messages.length > 0 &&
              messages[messages.length - 1]?.role === "user" && (
                <div className="flex gap-4 max-w-3xl mx-auto">
                  <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground text-sm">
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                      <path d="m15 5 4 4" />
                    </svg>
                  </div>
                  <div className="rounded-2xl px-5 py-3.5 bg-surface border border-border">
                    <div className="flex items-center gap-2">
                      <div className="flex gap-1">
                        <span
                          className="w-2 h-2 bg-primary rounded-full animate-bounce"
                          style={{ animationDelay: "0ms" }}
                        />
                        <span
                          className="w-2 h-2 bg-primary rounded-full animate-bounce"
                          style={{ animationDelay: "150ms" }}
                        />
                        <span
                          className="w-2 h-2 bg-primary rounded-full animate-bounce"
                          style={{ animationDelay: "300ms" }}
                        />
                      </div>
                      <span className="text-sm text-text-muted">
                        {t("scriptWriter.generatingScript")}
                      </span>
                    </div>
                  </div>
                </div>
              )}

            <div ref={messagesEndRef} />
          </div>

          {/* Suggestions */}
          {messages.length === 0 && (
            <div className="px-4 pb-4 sm:px-6">
              <div className="max-w-3xl mx-auto flex flex-wrap gap-2">
                {SUGGESTION_KEYS.map((key) => t(key)).map((s) => (
                  <button
                    key={s}
                    onClick={() => handleSend(s)}
                    disabled={isGenerating}
                    className="rounded-full border border-border bg-surface px-4 py-2 pointer-coarse:py-2.5 text-xs text-text-muted hover:text-text hover:border-primary/30 transition-all disabled:opacity-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Input */}
          <div
            data-composer
            className="border-t border-border bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4"
          >
            {/* Phones: message + send on top, tool buttons below. */}
            <div className="max-w-3xl mx-auto flex flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-3">
              {/* Gear icon = Model Settings */}
              <button
                onClick={() => setShowSettings((v) => !v)}
                className={cn(
                  "flex h-11 w-11 items-center justify-center rounded-xl border transition-colors flex-shrink-0",
                  showSettings
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-surface-elevated text-text-muted hover:text-text hover:border-primary/30",
                )}
                title={t("scriptWriter.modelSettings")}
                aria-label={t("scriptWriter.modelSettings")}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </button>

              {/* Voice button */}
              {voice.isSupported && (
                <VoiceButton
                  variant="icon"
                  isListening={voice.isListening}
                  isSupported={voice.isSupported}
                  onToggle={voice.toggleMic}
                  disabled={isGenerating}
                />
              )}

              {/* Script config toggle (hamburger menu) */}
              <button
                onClick={() => setShowScriptConfig((v) => !v)}
                className={cn(
                  "flex h-11 w-11 items-center justify-center rounded-xl border transition-colors flex-shrink-0",
                  showScriptConfig
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-surface-elevated text-text-muted hover:text-text hover:border-primary/30",
                )}
                title={t("scriptWriter.scriptConfigToggle")}
                aria-label={t("scriptWriter.scriptConfigToggle")}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <line x1="4" x2="20" y1="6" y2="6" />
                  <line x1="4" x2="16" y1="12" y2="12" />
                  <line x1="4" x2="12" y1="18" y2="18" />
                </svg>
              </button>

              {/* Input */}
              <input
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  committedTextRef.current = e.target.value;
                }}
                onKeyDown={handleKeyDown}
                placeholder={t("scriptWriter.inputPlaceholder")}
                aria-label={t("scriptWriter.inputPlaceholder")}
                disabled={isGenerating}
                className="order-first min-w-0 flex-1 basis-[calc(100%-3.25rem)] rounded-xl border border-border bg-surface-elevated px-4 py-3 text-sm text-text placeholder:text-text-dim outline-none focus:border-primary transition-colors disabled:opacity-50 sm:order-none sm:basis-auto"
              />

              {/* Send */}
              <button
                onClick={() => handleSend()}
                disabled={!input.trim() || isGenerating}
                aria-label={t("scriptWriter.send")}
                className="order-first flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary sm:order-none text-primary-foreground hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <line x1="22" x2="11" y1="2" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function MessageBubble({ message }: { message: ScriptMessage }) {
  const isUser = message.role === "user";
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
    }
  }, [message.content]);

  return (
    <div
      className={cn(
        "flex gap-3 sm:gap-4 max-w-3xl mx-auto animate-slide-up",
        isUser && "flex-row-reverse",
      )}
    >
      <div
        className={cn(
          "flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-sm",
          isUser
            ? "bg-surface-elevated text-text-muted"
            : "bg-primary text-primary-foreground",
        )}
      >
        {isUser ? (
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
        ) : (
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
            <path d="m15 5 4 4" />
          </svg>
        )}
      </div>
      <div
        className={cn(
          "min-w-0 rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5 text-sm leading-relaxed max-w-[85%] sm:max-w-[80%]",
          isUser
            ? "bg-primary text-primary-foreground ml-auto"
            : "bg-surface border border-border text-text",
        )}
      >
        {isUser ? (
          <p>{message.content}</p>
        ) : (
          <ScriptContent
            message={message}
            copied={copied}
            onCopy={handleCopy}
          />
        )}
      </div>
    </div>
  );
}

function ScriptContent({
  message,
  copied,
  onCopy,
}: {
  message: ScriptMessage;
  copied: boolean;
  onCopy: () => void;
}) {
  const { t } = useI18n();
  if (message.isStreaming && !message.content) {
    return (
      <div className="flex items-center gap-2 py-2">
        <div className="flex gap-1">
          <span
            className="w-2 h-2 bg-primary rounded-full animate-bounce"
            style={{ animationDelay: "0ms" }}
          />
          <span
            className="w-2 h-2 bg-primary rounded-full animate-bounce"
            style={{ animationDelay: "150ms" }}
          />
          <span
            className="w-2 h-2 bg-primary rounded-full animate-bounce"
            style={{ animationDelay: "300ms" }}
          />
        </div>
        <span className="text-sm text-text-muted">
          {t("scriptWriter.generatingScript")}
        </span>
      </div>
    );
  }

  return (
    <div>
      <Markdown content={message.content} />

      {message.isStreaming && (
        <div className="flex items-center gap-2 mt-2 py-1">
          <span className="w-1.5 h-1.5 bg-primary rounded-full animate-pulse" />
          <span className="text-xs text-text-muted">
            {t("scriptWriter.generating")}
          </span>
        </div>
      )}

      {!message.isStreaming && message.content && !message.isError && (
        <div className="mt-3 pt-3 border-t border-border/50">
          {/* Metadata */}
          <div className="flex flex-wrap items-center gap-3 mb-3">
            {message.duration && (
              <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
                ~{formatDuration(message.duration)}
              </span>
            )}
            {message.wordCount && (
              <span className="text-[11px] text-text-muted">
                {t("scriptWriter.words", { count: message.wordCount })}
              </span>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2">
            <button
              onClick={onCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-[11px] text-text-muted hover:text-text hover:border-primary/30 transition-colors"
            >
              {copied ? (
                <>
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  {t("scriptWriter.copied")}
                </>
              ) : (
                <>
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                  </svg>
                  {t("scriptWriter.copy")}
                </>
              )}
            </button>
            <button
              onClick={onCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-[11px] text-text-muted hover:text-text hover:border-primary/30 transition-colors"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" x2="12" y1="15" y2="3" />
              </svg>
              {t("scriptWriter.export")}
            </button>
          </div>

          {/* Thumbnail Prompt */}
          {message.thumbnailPrompt && (
            <div className="mt-3 p-2.5 rounded-lg bg-surface-elevated border border-border/50">
              <div className="text-[10px] font-medium text-text-muted mb-1 uppercase tracking-wide">
                {t("scriptWriter.thumbnailPrompt")}
              </div>
              <p className="text-xs text-text leading-relaxed">
                {message.thumbnailPrompt}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
