/**
 * Text-model settings of the chat-like tools (Post to X, X Trend Research,
 * Robotina): model, temperature and max tokens. Kept apart from
 * `ModelSettingsPanel` so stores and widgets can use them without loading
 * the panel's code.
 */
export interface ModelSettings {
  model: string;
  temperature: number;
  maxTokens: number;
}

export const DEFAULT_MODEL_SETTINGS: ModelSettings = {
  model: "deepseek-ai/DeepSeek-V4-Flash",
  temperature: 0.7,
  maxTokens: 300,
};

/**
 * Long-form tools (script writer) need a much larger output budget: the
 * DeepSeek V4 model spends part of `max_tokens` on reasoning, so 300 tokens
 * can be consumed entirely before any visible content is emitted.
 */
export const SCRIPT_WRITER_DEFAULT_SETTINGS: ModelSettings = {
  ...DEFAULT_MODEL_SETTINGS,
  maxTokens: 4000,
};
