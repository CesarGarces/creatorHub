"use client";

import { useState } from "react";
import { SendHorizontal } from "lucide-react";
import { Button } from "@creator-hub/ui";
import { SUPPORT_MESSAGE_MAX_LENGTH } from "@creator-hub/shared-types";
import { useI18n } from "@/i18n/i18n-provider";

interface SupportComposerProps {
  placeholder: string;
  disabled?: boolean;
  isSending?: boolean;
  /** Resolves true when sent (the text is cleared), false to keep it. */
  onSend: (content: string) => Promise<boolean>;
}

/** Shows the characters left once the message gets close to the limit. */
const COUNTER_FROM = SUPPORT_MESSAGE_MAX_LENGTH - 500;

export function SupportComposer({
  placeholder,
  disabled = false,
  isSending = false,
  onSend,
}: SupportComposerProps) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const canSend = !disabled && !isSending && text.trim().length > 0;

  const submit = async () => {
    if (!canSend) return;
    if (await onSend(text)) setText("");
  };

  return (
    <form
      className="border-t border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-end gap-2">
        <textarea
          aria-label={t("support.composer.label")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder={placeholder}
          disabled={disabled}
          maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
          rows={2}
          className="block max-h-40 min-h-11 w-full resize-none rounded-lg border border-border bg-surface px-3 py-2.5 text-base text-text placeholder:text-text-dim focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed sm:text-sm"
        />
        <Button
          type="submit"
          disabled={!canSend}
          isLoading={isSending}
          aria-label={
            isSending
              ? t("support.composer.sending")
              : t("support.composer.send")
          }
          className="h-11 shrink-0"
        >
          <SendHorizontal size={16} />
          <span className="hidden sm:inline">{t("support.composer.send")}</span>
        </Button>
      </div>
      <p className="mt-1.5 hidden text-[11px] text-text-dim sm:block">
        {text.length >= COUNTER_FROM
          ? t("support.composer.remaining", {
              count: SUPPORT_MESSAGE_MAX_LENGTH - text.length,
            })
          : t("support.composer.hint")}
      </p>
    </form>
  );
}
