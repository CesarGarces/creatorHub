const FRIENDLY_PATTERNS: Array<{ patterns: string[]; message: string }> = [
  // Image-to-image / image-to-video: checked first so provider noise in the
  // raw error (e.g. "limit") can't shadow the actionable message.
  {
    patterns: ["image_to_video_unsupported", "can't start from an image"],
    message:
      "This video model can't start from an image. Pick a model that supports image-to-video, or remove the image. Your credits are safe.",
  },
  {
    patterns: ["video_source_image_required", "needs a starting image"],
    message:
      "This video model needs a starting image. Attach one, or pick a text-to-video model. Your credits are safe.",
  },
  {
    patterns: ["image_to_image_unsupported", "does not support image-to-image"],
    message:
      "This model can't edit images. Pick a model that supports image editing, or remove the source image. Your credits are safe.",
  },
  {
    patterns: ["source image error"],
    message:
      "We couldn't load the source image. Select the variation again or re-upload the reference image. Your credits are safe.",
  },
  {
    patterns: [
      "429",
      "resource_exhausted",
      "rate limit",
      "quota",
      "credits",
      "billing",
      "depleted",
    ],
    message:
      "AI is taking a break. The provider is taking longer than usual to process the details. Don't worry, your credits are safe. Shall we try again?",
  },
  {
    patterns: ["timeout", "timed out"],
    message:
      "The request took too long. The provider might be busy. Your credits are safe. Shall we try again?",
  },
  {
    patterns: ["insufficient credits"],
    message: "You don't have enough credits. Buy more to keep generating.",
  },
  {
    patterns: [
      "prohibited",
      "sensitive content",
      "content policy",
      "20021",
      "content_moderation",
      "flagged",
      "content moderation",
    ],
    message:
      "The prompt was blocked by the AI provider's content filter. Please try a different prompt — avoid violence, adult content, or sensitive topics.",
  },
];

const DEFAULT_FRIENDLY_ERROR =
  "Something went wrong. Don't worry, your credits are safe. Shall we try again?";

export function getFriendlyError(errorMessage: string): string {
  const msg = errorMessage.toLowerCase();
  for (const { patterns, message } of FRIENDLY_PATTERNS) {
    if (patterns.some((p) => msg.includes(p))) {
      return message;
    }
  }
  return DEFAULT_FRIENDLY_ERROR;
}
