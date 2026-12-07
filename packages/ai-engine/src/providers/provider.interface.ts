import type {
  AIRequest,
  AIResponse,
  AIProvider,
  AITaskType,
  ProviderTier,
  AIStreamChunk,
} from "@creator-hub/shared-types";

export interface ImageGenerationOptions {
  prompt: string;
  negativePrompt?: string;
  width?: number;
  height?: number;
  numberOfImages?: number;
  model?: string;
  /**
   * Source image for image-to-image / editing: a data URI or http(s) URL.
   * Providers that can't use it must throw rather than silently ignore it.
   */
  imageUrl?: string;
  /**
   * Denoising strength for "img2img" models (0–1, higher = more change).
   * Ignored by instruction-based editors.
   */
  strength?: number;
  aspectRatio?: string;
}

export interface AIProviderInterface {
  readonly name: AIProvider;
  readonly supportedTasks: AITaskType[];
  readonly supportedModels: string[];
  readonly tier?: ProviderTier;
  /**
   * True when `generate()` forwards `AIRequest.images` to the model
   * (multimodal chat). Providers without it ignore images.
   */
  readonly supportsImageInput?: boolean;

  generate(request: AIRequest): Promise<AIResponse>;
  generateImage(options: ImageGenerationOptions): Promise<AIResponse>;
  generateVideo?(request: AIRequest): Promise<AIResponse>;
  generateStream?(request: AIRequest): AsyncGenerator<AIStreamChunk>;
  validateConfig(): boolean;
}
