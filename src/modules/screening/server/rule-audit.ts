import { dayWindow, type JobRecord } from "@/modules/crawling";
import { throwIfSyncCancelled } from "@/shared/lib/cancellation";
import { DailyModelLimit } from "../budget/daily-budget";
import type { createJobClassifier, LocalRule } from "./classifier";

/**
 * Local rule audit. A few jobs that a local rule rejected each day are kept as samples; during a
 * sync (off-peak, within the daily budget) the AI labels them without the local rules. The share
 * it finds to be relevant CN/US technical jobs estimates each rule's false rejections. Results are
 * only counted, never stored as jobs.
 */
export const SAMPLES_PER_RULE = 2;
export const SAMPLES_PER_DAY = 6;
const KEEP_SAMPLES_DAYS = 7;

const today = () => dayWindow(new Date()).date;

/** Keep this rejection as a sample if today's quota for the rule (and overall) is not used up. */
export async function recordRuleSample(db: D1Database, rule: LocalRule, job: JobRecord) {
  const day = today(), url = job.canonicalUrl || job.title;
  await db.prepare(`INSERT INTO rule_audit_samples(rule,day,payload_json,created_at)
    SELECT ?1,?2,?3,?4 WHERE
      (SELECT COUNT(*) FROM rule_audit_samples WHERE day=?2 AND rule=?1) + (SELECT COUNT(*) FROM rule_audits WHERE day=?2 AND rule=?1) < ?5
      AND (SELECT COUNT(*) FROM rule_audit_samples WHERE day=?2) + (SELECT COUNT(*) FROM rule_audits WHERE day=?2) < ?6
      AND NOT EXISTS (SELECT 1 FROM rule_audit_samples WHERE day=?2 AND json_extract(payload_json,'$.canonicalUrl')=?7)`)
    .bind(rule, day, JSON.stringify(job), new Date().toISOString(), SAMPLES_PER_RULE, SAMPLES_PER_DAY, url).run();
}

/**
 * Audit pending samples. Stops (keeping the rest) when the budget is used up or it is peak time;
 * a sample whose request fails for another reason is dropped so it cannot block the queue.
 */
export async function auditRuleSamples(db: D1Database, classifier: ReturnType<typeof createJobClassifier>) {
  await db.prepare("DELETE FROM rule_audit_samples WHERE day<?1").bind(dayWindow(new Date(Date.now() - KEEP_SAMPLES_DAYS * 86_400_000)).date).run();
  const { results } = await db.prepare("SELECT id,rule,day,payload_json FROM rule_audit_samples ORDER BY id LIMIT ?1")
    .bind(SAMPLES_PER_DAY * 2).all<{ id: number; rule: string; day: string; payload_json: string }>();
  let audited = 0;
  for (const sample of results) {
    throwIfSyncCancelled();
    let job: JobRecord;
    try { job = JSON.parse(sample.payload_json) as JobRecord; }
    catch { await db.prepare("DELETE FROM rule_audit_samples WHERE id=?1").bind(sample.id).run(); continue; }
    try {
      const decision = await classifier.audit(job);
      await db.batch([
        db.prepare("INSERT INTO rule_audits(rule,day,relevant,title,reason,created_at) VALUES(?1,?2,?3,?4,?5,?6)")
          .bind(sample.rule, sample.day, decision.accepted ? 1 : 0, `${job.company} · ${job.title}`.slice(0, 200), decision.reason.slice(0, 200), new Date().toISOString()),
        db.prepare("DELETE FROM rule_audit_samples WHERE id=?1").bind(sample.id),
      ]);
      audited++;
    } catch (error) {
      if (error instanceof DailyModelLimit) break;
      throwIfSyncCancelled();
      await db.prepare("DELETE FROM rule_audit_samples WHERE id=?1").bind(sample.id).run();
    }
  }
  return audited;
}

export type RuleAuditSummary = { days: number; rules: { rule: string; audited: number; relevant: number }[]; pending: number;
  examples: { rule: string; title: string; reason: string | null; day: string }[] };

/** Per rule: audited samples and how many the AI found relevant, over the last `days` days. */
export async function ruleAuditSummary(db: D1Database, days = 30): Promise<RuleAuditSummary> {
  const since = dayWindow(new Date(Date.now() - days * 86_400_000)).date;
  const { results: rules } = await db.prepare(`SELECT rule,COUNT(*) AS audited,COALESCE(SUM(relevant),0) AS relevant FROM rule_audits
    WHERE day>=?1 GROUP BY rule ORDER BY rule`).bind(since).all<{ rule: string; audited: number; relevant: number }>();
  const { results: examples } = await db.prepare(`SELECT rule,title,reason,day FROM rule_audits WHERE day>=?1 AND relevant=1 ORDER BY id DESC LIMIT 5`)
    .bind(since).all<{ rule: string; title: string; reason: string | null; day: string }>();
  const pending = (await db.prepare("SELECT COUNT(*) AS total FROM rule_audit_samples").first<{ total: number }>())?.total ?? 0;
  return { days, rules, pending, examples };
}
