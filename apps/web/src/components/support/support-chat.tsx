"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { ArrowLeft, Headset, MessageCirclePlus } from "lucide-react";
import { Badge, Button, Skeleton, cn } from "@creator-hub/ui";
import {
  SUPPORT_CATEGORIES,
  type SupportCategory,
  type SupportMessageView,
  type SupportTicketDetail,
} from "@creator-hub/shared-types";
import { useSupportStore } from "@/store/support.store";
import { useAuthStore } from "@/store/auth.store";
import { useI18n } from "@/i18n/i18n-provider";
import { SupportComposer } from "./support-composer";
import { SUPPORT_CATEGORY_ICONS, SUPPORT_STATUS_BADGE } from "./support-meta";

interface SupportChatProps {
  /** Phones: back to the list of requests. */
  onBack?: () => void;
}

/**
 * The support chat: "How can we help you?" with the three categories, then
 * the conversation with the support team (live over Socket.IO).
 */
export function SupportChat({ onBack }: SupportChatProps) {
  const activeTicketId = useSupportStore((s) => s.activeTicketId);
  const activeTicket = useSupportStore((s) => s.activeTicket);
  const isLoadingTicket = useSupportStore((s) => s.isLoadingTicket);

  if (activeTicketId && (isLoadingTicket || !activeTicket)) {
    return (
      <div className="flex h-full flex-col gap-3 p-4" aria-hidden="true">
        <Skeleton className="h-10 w-1/2 rounded-lg" />
        <Skeleton className="h-16 w-3/4 rounded-xl" />
        <Skeleton className="ml-auto h-16 w-2/3 rounded-xl" />
      </div>
    );
  }
  if (activeTicket) {
    return <Conversation ticket={activeTicket} onBack={onBack} />;
  }
  return <NewRequest onBack={onBack} />;
}

// ─── New request: greeting → category → first message ─────────

function NewRequest({ onBack }: SupportChatProps) {
  const { t } = useI18n();
  const userName = useAuthStore((s) => s.user?.name?.split(" ")[0]);
  const draftCategory = useSupportStore((s) => s.draftCategory);
  const pickCategory = useSupportStore((s) => s.pickCategory);
  const sendMessage = useSupportStore((s) => s.sendMessage);
  const isSending = useSupportStore((s) => s.isSending);

  const send = async (content: string) => {
    const ticket = await sendMessage(content);
    if (ticket && typeof ticket === "object") {
      toast.success(t("support.toasts.created", { id: ticket.supportId }));
      return true;
    }
    const error = useSupportStore.getState().error;
    if (error) toast.error(error);
    return false;
  };

  return (
    <div className="flex h-full flex-col">
      <ChatHeader onBack={onBack}>
        <p className="text-sm font-semibold text-text">
          {t("support.teamName")}
        </p>
      </ChatHeader>

      <MessageLog>
        <SupportBubble>
          {userName
            ? t("support.greeting", { name: userName })
            : t("support.greetingAnonymous")}
        </SupportBubble>

        {draftCategory ? (
          <>
            <UserBubble>
              <CategoryLabel category={draftCategory} />
            </UserBubble>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => pickCategory(null)}
                className="text-xs text-text-muted underline underline-offset-2 hover:text-text"
              >
                {t("support.changeCategory")}
              </button>
            </div>
            <SupportBubble>{t("support.categoryPicked")}</SupportBubble>
          </>
        ) : (
          <SupportBubble wide>
            <p className="mb-2">{t("support.chooseCategory")}</p>
            <div
              role="group"
              aria-label={t("support.chooseCategory")}
              className="grid gap-2"
            >
              {SUPPORT_CATEGORIES.map((category, i) => {
                const Icon = SUPPORT_CATEGORY_ICONS[category];
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => pickCategory(category)}
                    className="flex min-h-11 items-start gap-3 rounded-lg border border-border bg-surface px-3 py-2.5 text-left transition-colors hover:border-primary/60 hover:bg-primary/5"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                      <Icon size={15} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-text">
                        {i + 1}. {t(`support.categories.${category}.label`)}
                      </span>
                      <span className="block text-xs text-text-muted">
                        {t(`support.categories.${category}.description`)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </SupportBubble>
        )}
      </MessageLog>

      <SupportComposer
        placeholder={t("support.composer.firstPlaceholder")}
        disabled={!draftCategory}
        isSending={isSending}
        onSend={send}
      />
    </div>
  );
}

// ─── A request's conversation ──────────────────────────────────

function Conversation({
  ticket,
  onBack,
}: {
  ticket: SupportTicketDetail;
  onBack?: () => void;
}) {
  const { t, formatDate } = useI18n();
  const sendMessage = useSupportStore((s) => s.sendMessage);
  const startNewRequest = useSupportStore((s) => s.startNewRequest);
  const isSending = useSupportStore((s) => s.isSending);
  const closed = ticket.status === "CLOSED";

  const send = async (content: string) => {
    if (await sendMessage(content)) return true;
    const error = useSupportStore.getState().error;
    if (error) toast.error(error);
    return false;
  };

  return (
    <div className="flex h-full flex-col">
      <ChatHeader onBack={onBack}>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-text">
            <span className="font-mono text-primary">{ticket.supportId}</span>
            <Badge variant={SUPPORT_STATUS_BADGE[ticket.status]}>
              {t(`support.statuses.${ticket.status}`)}
            </Badge>
          </p>
          <p className="truncate text-xs text-text-muted">
            <CategoryLabel category={ticket.category} />
          </p>
        </div>
      </ChatHeader>

      <MessageLog scrollKey={`${ticket.id}:${ticket.messages.length}`}>
        {/* How the conversation started (same as the new request flow). */}
        <SupportBubble>{t("support.greetingAnonymous")}</SupportBubble>
        <UserBubble>
          <CategoryLabel category={ticket.category} />
        </UserBubble>

        {ticket.messages.map((message) => (
          <MessageBubble
            key={message.id}
            message={message}
            time={formatDate(message.createdAt, {
              dateStyle: "short",
              timeStyle: "short",
            })}
          />
        ))}

        <p
          className={cn(
            "mx-auto max-w-md rounded-full px-3 py-1 text-center text-xs",
            closed ? "bg-surface-elevated text-text-muted" : "text-text-dim",
          )}
        >
          {t(`support.statusNotes.${ticket.status}`)}
        </p>
      </MessageLog>

      {closed ? (
        <div className="border-t border-border p-3">
          <Button onClick={startNewRequest} className="h-11 w-full">
            <MessageCirclePlus size={16} />
            {t("support.newRequest")}
          </Button>
        </div>
      ) : (
        <SupportComposer
          placeholder={t("support.composer.placeholder")}
          isSending={isSending}
          onSend={send}
        />
      )}
    </div>
  );
}

// ─── Pieces ────────────────────────────────────────────────────

function ChatHeader({
  onBack,
  children,
}: {
  onBack?: () => void;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-3 border-b border-border px-4 py-3">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label={t("support.back")}
          className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-surface-elevated hover:text-text lg:hidden"
        >
          <ArrowLeft size={18} />
        </button>
      )}
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Headset size={18} />
      </span>
      {children}
    </div>
  );
}

/** Scrolls to the newest message when `scrollKey` changes. */
function MessageLog({
  children,
  scrollKey,
}: {
  children: React.ReactNode;
  scrollKey?: string;
}) {
  const { t } = useI18n();
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [scrollKey]);

  return (
    <div
      role="log"
      aria-live="polite"
      aria-label={t("support.title")}
      className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4"
    >
      {children}
      <div ref={endRef} />
    </div>
  );
}

function SupportBubble({
  children,
  wide = false,
}: {
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl rounded-tl-sm bg-surface-elevated px-3 py-2 text-sm text-text",
        wide ? "max-w-full sm:max-w-[85%]" : "max-w-[85%]",
      )}
    >
      {children}
    </div>
  );
}

function UserBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="ml-auto w-fit max-w-[85%] rounded-xl rounded-tr-sm border border-primary/20 bg-primary/15 px-3 py-2 text-sm text-text">
      {children}
    </div>
  );
}

function MessageBubble({
  message,
  time,
}: {
  message: SupportMessageView;
  time: string;
}) {
  const { t } = useI18n();
  const fromSupport = message.senderRole === "ADMIN";
  const content = (
    <>
      <p className="whitespace-pre-wrap break-words">{message.content}</p>
      <p className="mt-1 text-[10px] text-text-muted">
        {fromSupport
          ? `${message.senderName ?? t("support.teamName")} · ${time}`
          : time}
      </p>
    </>
  );
  return fromSupport ? (
    <SupportBubble>{content}</SupportBubble>
  ) : (
    <UserBubble>{content}</UserBubble>
  );
}

function CategoryLabel({ category }: { category: SupportCategory }) {
  const { t } = useI18n();
  const Icon = SUPPORT_CATEGORY_ICONS[category];
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon size={14} className="shrink-0" />
      {t(`support.categories.${category}.label`)}
    </span>
  );
}
