import { deepseekConfig } from "@/modules/screening/llm/deepseek-config";
import { AI_POLICY } from "@/modules/screening/domain/classification";
import { dailyModelBudget } from "@/modules/screening/budget/daily-budget";
import { isPeak } from "@/modules/screening/budget/peak";
import { searchProfile } from "./settings";
import { ruleAuditSummary } from "./rule-audit";

type UsageRow = { model: string; created_at: string; prompt_tokens: number | null; completion_tokens: number | null; cached_tokens: number | null };

/** This month's token usage per model, split by DeepSeek peak / off-peak hours (current windows). */
async function monthlyUsage(db: D1Database, monthStart: string, peakWindows: readonly string[]) {
  const { results } = await db.prepare("SELECT model,created_at,prompt_tokens,completion_tokens,cached_tokens FROM ai_usage WHERE created_at>=?1")
    .bind(monthStart).all<UsageRow>();
  const groups = new Map<string, { model: string; peak: boolean; calls: number; prompt_tokens: number; completion_tokens: number; cached_tokens: number }>();
  for (const row of results) {
    const peak = isPeak(new Date(row.created_at), peakWindows), key = `${row.model}\n${peak}`;
    const group = groups.get(key) ?? { model: row.model, peak, calls: 0, prompt_tokens: 0, completion_tokens: 0, cached_tokens: 0 };
    group.calls++; group.prompt_tokens += row.prompt_tokens ?? 0; group.completion_tokens += row.completion_tokens ?? 0; group.cached_tokens += row.cached_tokens ?? 0;
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Model configuration, queue sizes, today's budget and peak hours, this month's usage and the rule audits. */
export async function aiStatus(db: D1Database) {
  const config = deepseekConfig();
  const monthStart = new Date().toISOString().slice(0, 7)+"-01T00:00:00.000Z";
  const pending = await db.prepare("SELECT COUNT(*) AS total FROM jobs WHERE ai_policy IS NULL OR ai_policy<>?1").bind(AI_POLICY).first<{ total: number }>();
  const candidates = await db.prepare("SELECT COUNT(*) AS total FROM job_candidates WHERE expires_at>?1").bind(new Date().toISOString()).first<{ total: number }>();
  const dailyBudget = await dailyModelBudget(db);
  const usage = await monthlyUsage(db, monthStart, dailyBudget.peakWindows);
  const latestScreening = await db.prepare(`SELECT id,status,finished_at,ai_rule_rejected,ai_cache_hits,ai_requests
    FROM scrape_runs WHERE ai_rule_rejected IS NOT NULL ORDER BY id DESC LIMIT 1`).first();
  const profile = await searchProfile(db);
  return { profile, configured: !!config.apiKey, model: config.model, policy: AI_POLICY, pendingReview: pending?.total ?? 0,
    pendingCandidates: candidates?.total ?? 0, dailyBudget, latestScreening, monthStart, usage, ruleAudits: await ruleAuditSummary(db) };
}

/** Average local rule rejections per run, by reason, over the latest finished runs. */
export async function recentRuleRejections(db: D1Database, runs = 7) {
  const { results } = await db.prepare(`SELECT rule_rejections_json FROM scrape_runs
    WHERE rule_rejections_json IS NOT NULL AND finished_at IS NOT NULL ORDER BY id DESC LIMIT ?1`).bind(runs).all<{ rule_rejections_json: string }>();
  const total: Record<string, number> = {};
  for (const row of results) {
    try {
      for (const [reason, count] of Object.entries(JSON.parse(row.rule_rejections_json) as Record<string, number>))
        if (Number.isFinite(count)) total[reason] = (total[reason] ?? 0) + count;
    } catch { /* ignore a malformed row */ }
  }
  const perRun = Object.fromEntries(Object.entries(total).map(([reason, count]) => [reason, Math.round(count / results.length)]));
  return { runs: results.length, perRun };
}
