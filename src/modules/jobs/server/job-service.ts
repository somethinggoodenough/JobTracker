import { jobQuery, pagination, todayJobCondition } from "./job-query";
import { AI_POLICY, readAnalysis } from "@/modules/screening/domain/classification";
import { searchProfile } from "@/modules/screening";

/** One page of accepted jobs for the dashboard, with headline stats and the latest run. */
export async function listJobs(db: D1Database, url: URL) {
  const query = jobQuery(url, new Date(), await searchProfile(db));
  const count = await db.prepare(`SELECT COUNT(*) AS total FROM jobs j WHERE ${query.where}`)
    .bind(...query.bindings).first<{ total: number }>();
  const pages = pagination(count?.total ?? 0, query.page);
  const jobs = await db.prepare(`SELECT j.*, s.name AS source_name, s.adapter AS source_adapter,
    (SELECT a.id FROM applications a WHERE a.canonical_url=j.canonical_url OR a.job_key=j.dedupe_key LIMIT 1) AS application_id,
    m.seen_at, m.hidden_at, m.hidden_reason
    FROM jobs j JOIN sources s ON s.id = j.source_id LEFT JOIN job_marks m ON m.job_key = j.dedupe_key WHERE ${query.where}
    ORDER BY j.posted_at DESC, j.id DESC LIMIT ?${query.bindings.length+1} OFFSET ?${query.bindings.length+2}`)
    .bind(...query.bindings, pages.pageSize, pages.offset).all();
  const stats = await db.prepare(`SELECT COUNT(*) AS total, COUNT(DISTINCT company) AS companies,
    COALESCE(SUM(CASE WHEN ${todayJobCondition("?2", "?3")} THEN 1 ELSE 0 END),0) AS new_today
    FROM jobs j WHERE posted_at > ?1 AND ai_policy=?4 AND json_extract(ai_analysis,'$.accepted')=1
      AND (?5=1 OR j.publication_verified=1 OR j.freshness<>'baseline') AND ${query.scope}`)
    .bind(query.bindings[0], query.today.start, query.today.end, AI_POLICY, Number(query.includesBaseline)).first();
  const latestRun = await db.prepare("SELECT * FROM scrape_runs ORDER BY started_at DESC LIMIT 1").first();
  const pending = await db.prepare("SELECT COUNT(*) AS total FROM jobs WHERE ai_policy IS NULL OR ai_policy<>?1").bind(AI_POLICY).first<{ total: number }>();
  return {
    jobs: jobs.results.map(row => ({ ...row, classification: readAnalysis(row.ai_analysis, String(row.description || ""), String(row.location || "")) })),
    stats, latestRun, pagination: pages, today: query.today, pendingReview: pending?.total ?? 0,
  };
}

/** Totals for the MCP `get_job_stats` tool. */
export async function jobStats(db: D1Database) {
  const stats = await db.prepare(`SELECT COUNT(*) AS jobs, COUNT(DISTINCT company) AS companies,
    COUNT(DISTINCT source_id) AS sources FROM jobs`).first();
  const latest = await db.prepare("SELECT * FROM scrape_runs ORDER BY started_at DESC LIMIT 1").first();
  return { ...stats, latest };
}
