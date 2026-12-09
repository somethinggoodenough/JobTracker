import { deepseekProvider } from "@/modules/screening/llm/deepseek";
import type { ChatResult, LlmProvider } from "@/modules/screening/llm/provider";
import { AI_POLICY, CLASSIFIER_VERSION, careerLevels, jobCategories, WORK_AUTHORIZATION, type JobAnalysis, type JobDecision } from "../domain/classification";
import { currentSyncSignal, syncDelay, throwIfSyncCancelled } from "@/shared/lib/cancellation";
import { withDeadline } from "@/shared/lib/deadline";
import { localShortlist, SHORTLIST_VERSION } from "../rules/shortlist";
import { reserveModelRequest } from "../budget/daily-budget";
import { confirmedUsSponsorship } from "../domain/sponsorship";
import type { CoarseFilter, ScreeningRules } from "../domain/defaults";
import { systemPrompt } from "../domain/prompt";
import { currentScreeningRules, screeningIdentity } from "../rules/context";
import { recordRuleSample } from "./rule-audit";
import type { JobRecord } from "@/modules/crawling";

const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
/** Certain local rules only (see coarseFor): keywords, locations clearly outside China and the US, a missing JD. */
export function ruleRejection(job: JobRecord, coarse: CoarseFilter = currentScreeningRules().coarse): string | null {
  const text = normalize(`${job.title}\n${job.description}`);
  if (coarse.excludedKeywords.some(word => text.includes(normalize(word)))) return "本地预筛：包含已排除的关键词";
  if (coarse.requiredKeywords.length && !coarse.requiredKeywords.some(word => text.includes(normalize(word)))) return "本地预筛：未包含任一必需关键词";
  if (coarse.rejectSeniorTitles && /\b(senior|sr\.?|staff|principal|lead|manager|director|head|vp|vice president|distinguished)\b|高级|高級|资深|資深|总监|總監|负责人|負責人|专家|專家|经理|經理/i.test(job.title)) return "职位明确要求资深或管理级别";
  const location = job.location || "";
  const allowed = /\b(USA|US|United States|China|PRC)\b|美国|美國|中国|中國/i.test(location);
  if (coarse.rejectForeignLocations && !allowed && /\b(Canada|United Kingdom|UK|Germany|India|Singapore|Australia|France|Japan|Korea|Netherlands|Ireland|Switzerland|Israel|Poland|Spain|Brazil|Mexico)\b|加拿大|英国|德国|印度|新加坡|澳大利亚|法国|日本|韩国|荷兰|爱尔兰|瑞士|以色列/i.test(location)) return "工作地点明确不在中国或美国";
  if (!job.description?.trim()) return "JD 缺失，无法确认岗位、级别和技术要求";
  return null;
}

function evidence(text: unknown, haystack: string): text is string {
  return typeof text === "string" && text.trim().length >= 2 && text.length <= 350 && normalize(haystack).includes(normalize(text));
}
const absent = (value: unknown) => value === undefined || value === null || value === "";
/* eslint-disable @typescript-eslint/no-explicit-any -- validates untyped model JSON field by field */
/**
 * Validates the AI's labels. The AI labels every relevant CN/US technical job at any level;
 * which labels are shown is a homepage filter, so nothing here depends on the user's scope.
 * `skipRules` (rule audits) checks the labels without re-applying the local rules.
 */
export function parseDecision(value: unknown, job: JobRecord, coarse: CoarseFilter = currentScreeningRules().coarse, options: { skipRules?: boolean } = {}): JobDecision {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("AI 返回了无效的筛选结果");
  const data = value as Record<string, any>;
  if (typeof data.accepted !== "boolean" || typeof data.reason !== "string" || !data.reason.trim() || data.reason.length > 500) throw new Error("AI 筛选结果字段无效");
  if (!data.accepted) return { accepted: false, reason: data.reason.slice(0, 200) };
  if (!Array.isArray(data.categories) || !data.categories.length || data.categories.length > Object.keys(jobCategories).length || data.categories.some((v: unknown) => typeof v !== "string" || !Object.hasOwn(jobCategories, v)) || !Object.hasOwn(careerLevels, data.careerLevel)) throw new Error("AI 岗位分类或级别无效");
  if (!Array.isArray(data.countries) || !data.countries.length || data.countries.length > 2 || data.countries.some((v: unknown) => v !== "CN" && v !== "US")) throw new Error("AI 工作地点不符合中美限制");
  const posting = `${job.title}\n${job.description}`;
  if (!evidence(data.roleEvidence, posting) || !evidence(data.levelEvidence, posting) || !evidence(data.locationEvidence, `${job.location}\n${job.description}`)) throw new Error("AI 判断缺少可核实的原文依据");
  if (!Array.isArray(data.techStack) || data.techStack.length > 20 || data.techStack.some((tech: any) => !tech || typeof tech.name !== "string" || !tech.name.trim() || tech.name.length > 80 || !evidence(tech.evidence, job.description))) throw new Error("AI 技术栈缺少 JD 原文依据");
  // Optional labels: a missing field means "not stated"; a stated value needs a JD quote.
  const minYears = absent(data.minYears) ? null : data.minYears;
  if (minYears !== null && (typeof minYears !== "number" || !Number.isInteger(minYears) || minYears < 0 || minYears > 30 || !evidence(data.yearsEvidence, posting))) throw new Error("AI 经验年限缺少 JD 原文依据");
  const workAuthorization = absent(data.workAuthorization) ? null : data.workAuthorization;
  if (workAuthorization !== null && (!WORK_AUTHORIZATION.includes(workAuthorization) || !evidence(data.authEvidence, posting))) throw new Error("AI 身份要求缺少 JD 原文依据");
  if (!options.skipRules) { const rejected = ruleRejection(job, coarse); if (rejected) return { accepted: false, reason: rejected }; }
  const countries = [...new Set(data.countries as JobAnalysis["countries"])];
  const sponsorship = confirmedUsSponsorship(job.description, countries, data.usSponsorship, job.location);
  return { accepted: true, categories: [...new Set(data.categories)] as JobAnalysis["categories"], careerLevel: data.careerLevel,
    countries, techStack: data.techStack.map((t: any) => ({ name: t.name.trim(), evidence: t.evidence.trim() })),
    roleEvidence: data.roleEvidence, levelEvidence: data.levelEvidence, locationEvidence: data.locationEvidence, reason: data.reason.slice(0, 200),
    minYears, yearsEvidence: minYears === null ? null : String(data.yearsEvidence).trim(),
    workAuthorization, authEvidence: workAuthorization === null ? null : String(data.authEvidence).trim(),
    ...(sponsorship ? { usSponsorship: sponsorship } : {}) };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function classificationKey(job: JobRecord, model: string, revision: string | null = CLASSIFIER_VERSION, rules: ScreeningRules = currentScreeningRules()) {
  const identity = screeningIdentity(rules);
  const content = JSON.stringify([...(revision ? [revision, SHORTLIST_VERSION] : []), ...(identity ? [identity] : []), AI_POLICY, model, job.company, job.title, job.location, job.workplaceType || "", job.employmentType || "", job.department || "", job.description]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

/** The exact local rule behind a rejection reason (the reasons are fixed strings). */
export type LocalRule = "excluded_keyword" | "required_keyword" | "foreign_location" | "missing_jd" | "non_technical" | "no_technical_signal"
  | "senior_title" | "required_years" | "no_early_career_signal" | "other";
export function ruleOf(reason: string): LocalRule {
  if (/包含已排除的关键词/.test(reason)) return "excluded_keyword";
  if (/必需关键词/.test(reason)) return "required_keyword";
  if (/工作地点/.test(reason)) return "foreign_location";
  if (/JD 缺失/.test(reason)) return "missing_jd";
  if (/非目标|目标工程岗位以外/.test(reason)) return "non_technical";
  if (/技术职责线索/.test(reason)) return "no_technical_signal";
  if (/资深|管理级别/.test(reason)) return "senior_title";
  if (/经验超过/.test(reason)) return "required_years";
  if (/实习、应届/.test(reason)) return "no_early_career_signal";
  return "other";
}
/** Rules whose rejections are sampled for an AI audit (the others are certain or retired). */
export const AUDITED_RULES: readonly LocalRule[] = ["foreign_location", "non_technical", "no_technical_signal", "excluded_keyword", "required_keyword"];

/** Why the local rules rejected a candidate, grouped for the run summary. */
export type RejectionBucket = "level" | "location" | "role" | "keyword" | "missing_jd" | "stale" | "other";
export function rejectionBucket(reason: string): RejectionBucket {
  const rule = ruleOf(reason);
  if (rule === "excluded_keyword" || rule === "required_keyword") return "keyword";
  if (rule === "senior_title" || rule === "required_years" || rule === "no_early_career_signal") return "level";
  if (rule === "foreign_location") return "location";
  if (rule === "non_technical" || rule === "no_technical_signal") return "role";
  if (rule === "missing_jd") return "missing_jd";
  return "other";
}

export class ClassificationUnavailable extends Error {}
export class AwaitingClassification extends Error {
  constructor(public priority: number) { super("候选待模型审核"); }
}
class InvalidClassificationOutput extends ClassificationUnavailable {}
/**
 * `allowPeak`: review now even during DeepSeek peak hours (the user confirmed the higher price);
 * otherwise, with off-peak review on, a peak-hour request is deferred (see reserveModelRequest).
 */
export function createJobClassifier(db: D1Database, config: { apiKey: string; model: string; screening?: ScreeningRules; provider?: LlmProvider; allowPeak?: boolean }) {
  const settings = config.screening ?? currentScreeningRules();
  // Request-local promises: never share Worker I/O or AbortControllers between requests.
  const pending = new Map<string, Promise<JobDecision>>();
  let active = 0, fatal = "";
  const queue: (() => void)[] = [];
  const metrics = { calls: 0, requests: 0, cacheHits: 0, ruleRejected: 0, requestMs: 0, ruleReasons: {} as Partial<Record<RejectionBucket, number>> };
  const ruleRejected = async (reason: string, job: JobRecord) => {
    metrics.ruleRejected++; const bucket = rejectionBucket(reason); metrics.ruleReasons[bucket] = (metrics.ruleReasons[bucket] ?? 0) + 1;
    const rule = ruleOf(reason);
    if (AUDITED_RULES.includes(rule)) await recordRuleSample(db, rule, job).catch(() => { /* sampling never fails a sync */ });
  };
  const provider = config.provider ?? deepseekProvider({ apiKey: config.apiKey, model: config.model });
  const name = provider.displayName;
  async function remote(job: JobRecord, key: string, feedback?: string, options: { skipRules?: boolean } = {}): Promise<JobDecision> {
    if (active >= 4) await new Promise<void>(resolve => queue.push(resolve));
    else active++;
    try {
      throwIfSyncCancelled();
      if (fatal) throw new ClassificationUnavailable(fatal);
      if (!provider.configured) throw new ClassificationUnavailable(`未读取到 ${name} API Key，请检查 .env 后重启本地服务`);
      let result: ChatResult | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        throwIfSyncCancelled();
        // Reserve every outbound attempt, including retries and corrective requests.
        await reserveModelRequest(db, new Date(), { allowPeak: config.allowPeak });
        throwIfSyncCancelled();
        const requestStarted = Date.now();
        try {
          metrics.requests++;
          result = await withDeadline(`${name} 请求`, 60_000, currentSyncSignal(), signal => provider.complete({
            json: true, maxTokens: feedback ? 2200 : 1600,
            messages: [{ role: "system", content: systemPrompt(settings.aiPrompt) },
                { role: "user", content: JSON.stringify({ title: job.title, company: job.company, location: job.location,
                  employmentType: job.employmentType, workplaceType: job.workplaceType, department: job.department, jd: job.description }) },
                ...(feedback ? [{ role: "user" as const, content: `Your previous response failed validation: ${feedback}. Correct the JSON schema and exact verbatim evidence using ONLY the job data above. Use only the allowed category, level, country and workAuthorization codes; set minYears/workAuthorization to null when the JD states none. If the work location or role relevance cannot be established, return accepted:false with a reason.` }] : [])],
          }, signal));
        } catch {
          throwIfSyncCancelled();
          throw new ClassificationUnavailable(`${name} 请求超时或网络异常，本条未入库，下次同步重试`);
        } finally { metrics.requestMs += Date.now() - requestStarted; }
        if (!result.ok && (result.status === 429 || result.status >= 500) && attempt === 0) { await syncDelay(1500); continue; }
        break;
      }
      if (!result?.ok) {
        const code = result?.status ?? 0;
        if ([401,402,403,404].includes(code)) fatal = `${name} HTTP ${code}：请检查密钥、余额或模型配置；未筛选职位不会入库`;
        throw new ClassificationUnavailable(fatal || `${name} HTTP ${code}，本条未入库，下次同步重试`);
      }
      throwIfSyncCancelled();
      metrics.calls++;
      // Record only token counts/model. Never persist credentials, prompts or job payloads here.
      await db.prepare("INSERT INTO ai_usage (id,model,prompt_tokens,completion_tokens,cached_tokens,created_at) VALUES (?1,?2,?3,?4,?5,?6)")
        .bind(crypto.randomUUID(), provider.model, result.usage.inputTokens, result.usage.outputTokens, result.usage.cachedTokens, new Date().toISOString()).run();
      let decision: JobDecision;
      try {
        if (result.finishReason !== "stop") throw new Error("Incomplete JSON");
        decision = parseDecision(JSON.parse(result.text || ""), job, settings.coarse, options);
      } catch (error) {
        const detail = error instanceof Error && error.message.startsWith("AI ") ? error.message : "JSON 不完整或格式无效";
        throw new InvalidClassificationOutput(`${name} ${detail}，本条未入库，下次同步重试`);
      }
      throwIfSyncCancelled();
      const now = new Date().toISOString();
      await db.prepare("INSERT OR REPLACE INTO job_evaluations (cache_key,decision_json,model,created_at,expires_at) VALUES (?1,?2,?3,?4,?5)")
        .bind(key, JSON.stringify(decision), provider.model, now, new Date(Date.now()+30*86400000).toISOString()).run();
      return decision;
    } finally { const next = queue.shift(); if (next) next(); else active--; }
  }
  /** One request with a corrective retry when the output fails validation. */
  async function classify(job: JobRecord, key: string, options: { skipRules?: boolean } = {}) {
    try { return await remote(job, key, undefined, options); }
    catch (error) {
      // One corrective retry, after remote() has released its concurrency slot.
      // An API/auth/network error never becomes an eligibility rejection.
      if (error instanceof InvalidClassificationOutput) return remote(job, key, error.message, options);
      throw error;
    }
  }
  return {
    settings,
    metrics,
    async evaluate(job: JobRecord, options: { cacheOnly?: boolean } = {}): Promise<JobDecision> {
      throwIfSyncCancelled();
      const reason = ruleRejection(job, settings.coarse);
      if (reason) { await ruleRejected(reason, job); return { accepted: false, reason }; }
      const key = await classificationKey(job, provider.model, CLASSIFIER_VERSION, settings);
      if (pending.has(key)) { metrics.cacheHits++; return pending.get(key)!; }
      const promise = (async () => {
        const row = await db.prepare("SELECT decision_json FROM job_evaluations WHERE cache_key=?1 AND expires_at>?2").bind(key, new Date().toISOString()).first<{ decision_json: string }>();
        if (row) { try { const decision = parseDecision(JSON.parse(row.decision_json), job, settings.coarse); metrics.cacheHits++; return decision; } catch { /* Reclassify corrupt/obsolete cache. */ } }
        // The old role policy was narrower. Its approvals remain valid; old
        // rejections must be reconsidered under the expanded role categories.
        const oldKey = await classificationKey(job, provider.model, null, settings);
        const legacy = await db.prepare("SELECT decision_json FROM job_evaluations WHERE cache_key=?1 AND expires_at>?2").bind(oldKey, new Date().toISOString()).first<{ decision_json: string }>();
        if (legacy) {
          try { const old = JSON.parse(legacy.decision_json); if (old.accepted === true) { const decision = parseDecision(old, job, settings.coarse); metrics.cacheHits++; return decision; } } catch { /* Ignore invalid legacy entries. */ }
        }
        const shortlist = localShortlist(job, settings.coarse);
        if (shortlist.reason) { await ruleRejected(shortlist.reason, job); return { accepted: false as const, reason: shortlist.reason }; }
        if (options.cacheOnly) throw new AwaitingClassification(shortlist.priority);
        return classify(job, key);
      })();
      pending.set(key, promise);
      // Only deduplicate in-flight calls. Keeping settled promises can retain full
      // JD/fetch contexts through async stacks during a large historical review.
      try { return await promise; } finally { pending.delete(key); }
    },
    /**
     * Rule audit: label a job a local rule rejected, without the local rules. The result is only
     * counted (see rule-audit.ts), never stored as a job; its cache key is kept apart.
     */
    async audit(job: JobRecord): Promise<JobDecision> {
      const key = "audit:" + await classificationKey(job, provider.model, CLASSIFIER_VERSION, settings);
      return classify(job, key, { skipRules: true });
    },
  };
}
