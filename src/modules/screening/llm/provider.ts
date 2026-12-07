// Provider-neutral chat completion contract used by the classifier. Retries, deadlines,
// the daily request budget, validation and caching stay in the classifier; a provider
// only performs one HTTP request and normalizes the response.
export type ChatMessage = { role: "system" | "user"; content: string };

export type ChatRequest = {
  messages: ChatMessage[];
  maxTokens: number;
  /** Ask for a JSON object response. */
  json: true;
};

export type ChatResult =
  | { ok: false; status: number }
  | {
    ok: true;
    status: number;
    /** "stop" when the model finished normally. */
    finishReason?: string;
    text?: string;
    usage: { inputTokens: number; outputTokens: number; cachedTokens: number };
  };

export interface LlmProvider {
  /** Stable id, e.g. "deepseek". */
  id: string;
  /** Model name recorded in ai_usage and used in cache keys. */
  model: string;
  /** Shown in user-facing error messages. */
  displayName: string;
  /** False when credentials are missing; the classifier then queues candidates. */
  configured: boolean;
  complete(request: ChatRequest, signal: AbortSignal): Promise<ChatResult>;
}
