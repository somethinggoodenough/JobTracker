// The only place that reads environment variables / Worker bindings for configuration.
// Values come from the root .env (wrangler --env-file) and from tools/dev/start-local.mjs.
import { env } from "cloudflare:workers";
import { z } from "zod";
import { DEFAULT_DEEPSEEK_MODEL } from "@/lib/classification-types";

const bindings = () => env as unknown as Record<string, unknown>;

/** Positive integer up to `max`; anything else (missing, malformed, out of range) → fallback. */
const boundedInt = (fallback: number, max: number) =>
  z.coerce.number().int().positive().max(max).catch(fallback);

const syncTuningSchema = z.object({
  JOB_RADAR_SOURCE_CONCURRENCY: boundedInt(6, 12),
  JOB_RADAR_HTTP_CONCURRENCY: boundedInt(12, 24),
  JOB_RADAR_AI_CONCURRENCY: boundedInt(3, 4),
  JOB_RADAR_SOURCE_TIMEOUT_SECONDS: boundedInt(180, 600),
  JOB_RADAR_RUN_TIMEOUT_SECONDS: boundedInt(2700, 3600),
});

export function syncTuning() {
  const value = syncTuningSchema.parse(bindings());
  return {
    sources: value.JOB_RADAR_SOURCE_CONCURRENCY,
    requests: value.JOB_RADAR_HTTP_CONCURRENCY,
    ai: value.JOB_RADAR_AI_CONCURRENCY,
    sourceTimeoutMs: value.JOB_RADAR_SOURCE_TIMEOUT_SECONDS * 1000,
    runTimeoutMs: value.JOB_RADAR_RUN_TIMEOUT_SECONDS * 1000,
  };
}

export function deepseekConfig() {
  const values = bindings();
  const apiKey = String(values.DEEPSEEK_API_KEY || values.deepseekapi || "").trim();
  const model = String(values.DEEPSEEK_MODEL || DEFAULT_DEEPSEEK_MODEL).trim();
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(model)) throw new Error("DEEPSEEK_MODEL 配置无效");
  return { apiKey, model };
}

const localCrawlerSchema = z.object({
  JOB_RADAR_CRAWLER_PORT: z.coerce.number().int().positive().max(65535),
  JOB_RADAR_CRAWLER_KEY: z.string(),
});

/** Set by tools/dev/start-local.mjs when the local Node crawl service is running; otherwise null. */
export function localCrawlerConfig() {
  const parsed = localCrawlerSchema.safeParse(bindings());
  if (!parsed.success) return null;
  return {
    base: `http://127.0.0.1:${parsed.data.JOB_RADAR_CRAWLER_PORT}`,
    authorization: `Bearer ${parsed.data.JOB_RADAR_CRAWLER_KEY}`,
  };
}
