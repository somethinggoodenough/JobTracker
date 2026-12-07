// Reads Worker env, so only server entry points (sync, API routes) import this file;
// the provider itself stays runtime-neutral and testable in Node.
import { llmEnv } from "@/platform/config";
import { DEFAULT_DEEPSEEK_MODEL } from "@/modules/screening/domain/classification";

/** DeepSeek key/model from .env (`deepseekapi` or DEEPSEEK_API_KEY, optional DEEPSEEK_MODEL). */
export function deepseekConfig() {
  const env = llmEnv();
  const apiKey = env.deepseekApiKey;
  const model = (env.deepseekModel || DEFAULT_DEEPSEEK_MODEL).trim();
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(model)) throw new Error("DEEPSEEK_MODEL 配置无效");
  return { apiKey, model };
}
