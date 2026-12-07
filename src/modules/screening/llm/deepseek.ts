import type { LlmProvider } from "./provider";

type DeepSeekResponse = {
  choices?: { finish_reason?: string; message?: { content?: string } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number };
};

const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0;

export function deepseekProvider({ apiKey, model }: { apiKey: string; model: string }): LlmProvider {
  return {
    id: "deepseek",
    model,
    displayName: "DeepSeek",
    configured: !!apiKey,
    async complete({ messages, maxTokens }, signal) {
      const response = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        signal,
        body: JSON.stringify({ model, thinking: { type: "disabled" }, temperature: 0, max_tokens: maxTokens,
          response_format: { type: "json_object" }, messages }),
      });
      if (signal.aborted) {
        void response.body?.cancel().catch(() => {});
        signal.throwIfAborted();
      }
      if (!response.ok) {
        await response.body?.cancel();
        return { ok: false, status: response.status };
      }
      const data = await response.json() as DeepSeekResponse;
      const usage = data.usage || {};
      return {
        ok: true,
        status: response.status,
        finishReason: data.choices?.[0]?.finish_reason,
        text: data.choices?.[0]?.message?.content,
        usage: { inputTokens: count(usage.prompt_tokens), outputTokens: count(usage.completion_tokens), cachedTokens: count(usage.prompt_cache_hit_tokens) },
      };
    },
  };
}
