import { create } from "zustand";
import { localizeError } from "@/i18n/errors";
import api from "@/lib/api";

// ─── Types (mirror the API payloads) ─────────────────────────

export interface CommunityBotConfig {
  id: string;
  userId: string;
  isEnabled: boolean;
  modelId: string;
  temperature: number;
  maxTokens: number;
  systemPromptExtra: string | null;
  useStyleProfile: boolean;
  historyLength: number;
  dailyReplyLimit: number;
  perContactCooldownSec: number;
}

export type ChannelStatus =
  | "DISCONNECTED"
  | "CONNECTING"
  | "AWAITING_QR"
  | "ACTIVE"
  | "REQUIRES_RESCAN"
  | "ERROR";

export interface CommunityChannel {
  id: string;
  type: "TELEGRAM" | "WHATSAPP" | "INSTAGRAM";
  status: ChannelStatus;
  qrDataUrl: string | null;
  externalIdentity: string | null;
  lastConnectedAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  messageCount: number;
  lastMessageAt: string | null;
  contact: {
    externalId: string;
    username: string | null;
    displayName: string | null;
    isBlocked: boolean;
  };
  channel: { type: CommunityChannel["type"] };
  messages: Array<{
    content: string;
    direction: "INBOUND" | "OUTBOUND";
    status: string;
    createdAt: string;
  }>;
}

export interface ConversationMessage {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  content: string;
  status: string;
  skipReason: string | null;
  modelId: string | null;
  creditsUsed: number | null;
  createdAt: string;
}

export interface PlaygroundResult {
  reply: string;
  modelId: string;
  creditsUsed: number;
  balance: number;
}

interface ApiEnvelope<T> {
  success: boolean;
  data: T;
}

interface Paginated<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

// ─── Store ───────────────────────────────────────────────────

interface CommunityBotState {
  config: CommunityBotConfig | null;
  channels: CommunityChannel[];
  conversations: ConversationSummary[];
  conversationsTotal: number;
  activeConversationId: string | null;
  activeMessages: ConversationMessage[];
  playgroundHistory: Array<{ input: string; result: PlaygroundResult }>;
  isLoadingConfig: boolean;
  isLoadingChannels: boolean;
  isLoadingConversations: boolean;
  isLoadingMessages: boolean;
  isSavingConfig: boolean;
  isConnecting: boolean;
  isPlaygroundLoading: boolean;
  error: string | null;
  qrDataUrl: string | null;
  /** When the currently displayed QR was last refreshed (ms epoch). */
  qrReceivedAt: number | null;

  fetchConfig: () => Promise<void>;
  updateConfig: (
    patch: Partial<Omit<CommunityBotConfig, "id" | "userId">>,
  ) => Promise<CommunityBotConfig | null>;
  fetchChannels: (silent?: boolean) => Promise<void>;
  connectTelegram: (botToken: string) => Promise<boolean>;
  connectWhatsApp: () => Promise<boolean>;
  disconnectChannel: (type: CommunityChannel["type"]) => Promise<void>;
  fetchConversations: (page?: number) => Promise<void>;
  openConversation: (conversationId: string) => Promise<void>;
  closeConversation: () => void;
  sendPlaygroundMessage: (message: string) => Promise<void>;
  applyChannelStatus: (update: {
    channelId: string;
    status: ChannelStatus;
    externalIdentity?: string;
    error?: string;
    qrDataUrl?: string;
  }) => void;
}

export const useCommunityBotStore = create<CommunityBotState>()((set, get) => ({
  config: null,
  channels: [],
  conversations: [],
  conversationsTotal: 0,
  activeConversationId: null,
  activeMessages: [],
  playgroundHistory: [],
  isLoadingConfig: false,
  isLoadingChannels: false,
  isLoadingConversations: false,
  isLoadingMessages: false,
  isSavingConfig: false,
  isConnecting: false,
  isPlaygroundLoading: false,
  error: null,
  qrDataUrl: null,
  qrReceivedAt: null,

  fetchConfig: async () => {
    set({ isLoadingConfig: true, error: null });
    try {
      const res = await api.get<ApiEnvelope<CommunityBotConfig>>(
        "/community-bot/config",
      );
      set({ config: res.data });
    } catch (err) {
      set({
        error: localizeError(err, "communityBot.errors.loadConfig"),
      });
    } finally {
      set({ isLoadingConfig: false });
    }
  },

  updateConfig: async (patch) => {
    set({ isSavingConfig: true, error: null });
    try {
      const res = await api.put<ApiEnvelope<CommunityBotConfig>>(
        "/community-bot/config",
        patch,
      );
      set({ config: res.data });
      return res.data;
    } catch (err) {
      set({
        error: localizeError(err, "communityBot.errors.saveConfig"),
      });
      return null;
    } finally {
      set({ isSavingConfig: false });
    }
  },

  fetchChannels: async (silent = false) => {
    if (!silent) set({ isLoadingChannels: true, error: null });
    try {
      const res = await api.get<ApiEnvelope<CommunityChannel[]>>(
        "/community-bot/channels",
      );
      // The worker persists the pairing QR and rotates it every ~20s, so a
      // silent poll picks up fresh codes even when the WebSocket event was
      // missed. Only a *changed* code resets the expiry countdown.
      const whatsApp = res.data.find((channel) => channel.type === "WHATSAPP");
      const nextQr = whatsApp?.qrDataUrl ?? null;
      const previousQr = get().qrDataUrl;
      set({
        channels: res.data,
        qrDataUrl: nextQr,
        qrReceivedAt:
          nextQr && nextQr !== previousQr
            ? Date.now()
            : nextQr
              ? get().qrReceivedAt
              : null,
      });
    } catch (err) {
      if (!silent) {
        set({
          error: localizeError(err, "communityBot.errors.loadChannels"),
        });
      }
    } finally {
      if (!silent) set({ isLoadingChannels: false });
    }
  },

  connectTelegram: async (botToken) => {
    set({ isConnecting: true, error: null });
    try {
      await api.post<ApiEnvelope<CommunityChannel>>(
        "/community-bot/channels/telegram/connect",
        { botToken },
      );
      // The worker confirms asynchronously via WebSocket; fetch to show
      // the CONNECTING state immediately.
      await get().fetchChannels();
      return true;
    } catch (err) {
      set({
        error: localizeError(err, "communityBot.errors.connectTelegram"),
      });
      return false;
    } finally {
      set({ isConnecting: false });
    }
  },

  connectWhatsApp: async () => {
    set({ isConnecting: true, error: null });
    try {
      await api.post<ApiEnvelope<CommunityChannel>>(
        "/community-bot/channels/whatsapp/connect",
      );
      // The worker will start Baileys, generate QR, and push via WebSocket
      await get().fetchChannels();
      return true;
    } catch (err) {
      set({
        error: localizeError(err, "communityBot.errors.connectWhatsApp"),
      });
      return false;
    } finally {
      set({ isConnecting: false });
    }
  },

  disconnectChannel: async (type) => {
    set({ error: null });
    try {
      await api.delete<ApiEnvelope<CommunityChannel>>(
        `/community-bot/channels/${type.toLowerCase()}/disconnect`,
      );
      await get().fetchChannels();
    } catch (err) {
      set({
        error: localizeError(err, "communityBot.errors.disconnect"),
      });
    }
  },

  fetchConversations: async (page = 1) => {
    set({ isLoadingConversations: true, error: null });
    try {
      const res = await api.get<Paginated<ConversationSummary>>(
        "/community-bot/conversations",
        { params: { page: String(page), limit: "20" } },
      );
      set({ conversations: res.data, conversationsTotal: res.meta.total });
    } catch (err) {
      set({
        error: localizeError(err, "communityBot.errors.loadConversations"),
      });
    } finally {
      set({ isLoadingConversations: false });
    }
  },

  openConversation: async (conversationId) => {
    set({
      activeConversationId: conversationId,
      isLoadingMessages: true,
      error: null,
    });
    try {
      const res = await api.get<Paginated<ConversationMessage>>(
        `/community-bot/conversations/${conversationId}/messages`,
        { params: { page: "1", limit: "50" } },
      );
      set({ activeMessages: res.data });
    } catch (err) {
      set({
        error: localizeError(err, "communityBot.errors.loadMessages"),
      });
    } finally {
      set({ isLoadingMessages: false });
    }
  },

  closeConversation: () =>
    set({ activeConversationId: null, activeMessages: [] }),

  sendPlaygroundMessage: async (message) => {
    set({ isPlaygroundLoading: true, error: null });
    try {
      const res = await api.post<ApiEnvelope<PlaygroundResult>>(
        "/community-bot/playground",
        { message },
      );
      set({
        playgroundHistory: [
          { input: message, result: res.data },
          ...get().playgroundHistory,
        ],
      });
    } catch (err) {
      set({
        error: localizeError(err, "communityBot.errors.playground"),
      });
    } finally {
      set({ isPlaygroundLoading: false });
    }
  },

  applyChannelStatus: (update) => {
    const previousQr = get().qrDataUrl;
    // Only AWAITING_QR keeps a QR; any other state drops it.
    const nextQr =
      update.qrDataUrl ?? (update.status === "AWAITING_QR" ? previousQr : null);

    set({
      channels: get().channels.map((channel) =>
        channel.id === update.channelId
          ? {
              ...channel,
              status: update.status,
              qrDataUrl: nextQr,
              externalIdentity:
                update.externalIdentity ?? channel.externalIdentity,
              lastError: update.error ?? null,
              lastConnectedAt:
                update.status === "ACTIVE"
                  ? new Date().toISOString()
                  : channel.lastConnectedAt,
            }
          : channel,
      ),
      qrDataUrl: nextQr,
      qrReceivedAt:
        nextQr && nextQr !== previousQr
          ? Date.now()
          : nextQr
            ? get().qrReceivedAt
            : null,
    });
  },
}));
