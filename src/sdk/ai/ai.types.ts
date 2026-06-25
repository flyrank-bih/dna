export interface AiPromptInput {
  systemPrompt: string;
  userPrompt: string;
}

export type AiExecutionMode = "inline" | "deferred" | "off";

export interface AiRuntimeOptions {
  mode?: AiExecutionMode;
  fetch?: typeof fetch;
  maxRetries?: number;
}

export interface AiProviderUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  model?: string;
}

export interface AiJsonResult<TOutput> {
  data: TOutput;
  usage?: AiProviderUsage;
}
