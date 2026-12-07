export type EventName =
  | "marketing.credit_threshold"
  | "marketing.credit_depleted"
  | "credit.state_reached"
  | "user.plan.upgraded"
  | "tool.used"
  | "tool.enabled"
  | "tool.disabled"
  | "credits.deducted"
  | "credits.added"
  | "credits.depleted"
  | "user.registered"
  | "user.subscribed"
  | "ai.request.started"
  | "ai.request.completed"
  | "ai.request.failed"
  | "image.generated"
  | "storage.file.uploaded"
  | "storage.file.deleted"
  | "thumbnail.completed"
  | "thumbnail.failed"
  | "video.completed"
  | "video.failed"
  | "translation.completed"
  | "translation.failed"
  | "payment.success"
  | "payment.failed"
  | "payment.pending";

export interface BaseEvent {
  id: string;
  name: EventName;
  timestamp: Date;
  correlationId?: string;
  userId?: string;
  toolId?: string;
}

export interface ToolUsedEvent extends BaseEvent {
  name: "tool.used";
  payload: {
    toolId: string;
    userId: string;
    creditsUsed: number;
    provider?: string;
    duration: number;
    success: boolean;
  };
}

export interface CreditsDeductedEvent extends BaseEvent {
  name: "credits.deducted";
  payload: {
    userId: string;
    amount: number;
    balance: number;
    toolId?: string;
  };
}

export interface AIRequestCompletedEvent extends BaseEvent {
  name: "ai.request.completed";
  payload: {
    requestId: string;
    provider: string;
    model: string;
    latency: number;
    creditsConsumed: number;
    toolId: string;
  };
}

export interface MarketingCreditThresholdEvent {
  userId: string;
  threshold: number;
  creditsRemaining: number;
  /** Balance before the deduction that crossed the threshold. */
  previousCredits?: number;
  timestamp: Date;
}

export interface MarketingCreditDepletedEvent {
  userId: string;
  /** Set when the balance reached 0 through a deduction. */
  creditsRemaining?: number;
  /** Set when the balance reached 0 through a deduction. */
  previousCredits?: number;
  timestamp: Date;
}

export interface UserPlanUpgradedEvent {
  userId: string;
  fromPlan: string;
  toPlan: string;
  timestamp: Date;
}

export interface ThumbnailCompletedEvent {
  userId: string;
  key: string;
  bucket: string;
  imageId: string;
  /** BullMQ job id, so clients can match the result to their request. */
  jobId?: string;
  /** Variation this image was edited from (image-to-image), if any. */
  parentImageId?: string | null;
  /** Generation session the (held) image belongs to. */
  workflowId?: string | null;
  /** True when `imageId` is a temporary held image, not a saved asset. */
  held?: boolean;
}

export interface ThumbnailFailedEvent {
  userId: string;
  error: string;
  rawError?: string;
  jobId?: string;
}

export interface ThumbnailReadyPayload {
  url: string;
  imageId: string;
  parentImageId?: string | null;
  workflowId?: string | null;
  held?: boolean;
}

export interface VideoCompletedEvent {
  userId: string;
  key: string;
  bucket: string;
  videoId: string;
}

export interface VideoFailedEvent {
  userId: string;
  error: string;
  rawError?: string;
  jobId?: string;
}

export interface VideoReadyPayload {
  url: string;
  videoId: string;
}

export interface TranslationCompletedEvent {
  userId: string;
  translationId: string;
  content: string;
}

export interface TranslationFailedEvent {
  userId: string;
  error: string;
  rawError?: string;
  jobId?: string;
}

export interface TranslationReadyPayload {
  content: string;
  translationId: string;
}

export interface ToolJobUpdatePayload {
  toolId: string;
  jobId: string;
  status: "completed" | "failed";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any;
}

export interface PaymentSuccessEvent {
  userId: string;
  gatewayTxId: string;
  amount: number;
  balance: number;
  gateway: string;
  timestamp: Date;
}

export interface PaymentFailedEvent {
  userId: string;
  gatewayTxId: string;
  reason: string;
  gateway: string;
  timestamp: Date;
}

export interface PaymentPendingEvent {
  userId: string;
  gatewayTxId: string;
  reason: string;
  gateway: string;
  timestamp: Date;
}

export type PlatformEvent =
  | ToolUsedEvent
  | CreditsDeductedEvent
  | AIRequestCompletedEvent;
