import { jobQuery, pagination, todayJobCondition } from "./job-query";
import { AI_POLICY, readAnalysis } from "@/modules/screening/domain/classification";
import { searchProfile } from "@/modules/screening";
import { matchResumes } from "@/modules/resumes";
import { bestResumeMatch, jdSkillNames, type MatchResume } from "@/modules/screening/domain/match";

const JOB_COLUMNS = `j.*, s.name AS source_name, s.adapter AS source_adapter,
    (SELECT a.id FROM applications a WHERE a.canonical_url=j.canonical_url OR a.job_key=j.dedupe_key LIMIT 1) AS application_id,
    m.seen_at, m.hidden_at, m.hidden_reason
    FROM jobs j JOIN sources s ON s.id = j.source_id LEFT JOIN job_marks m ON m.job_key = j.dedupe_key`;

function stackOf(analysis: unknown) {
  if (typeof analysis !== "string") return [];
  try { return jdSkillNames((JSON.parse(analysis) as { techStack?: unknown })?.techStack); } catch { return []; }
}

/**
 * ?sort=match: rank every job in the current filter by its best resume match (jobs without a
 * score last, newest first within a score), then return the requested page's ids. The filtered
 * set is a few hundred jobs within the retention window, so this runs in memory.
 */
async function matchOrderedIds(db: D1Database, where: string, bindings: (string | number)[], resumes: MatchResume[], offset: number, size: number) {
  const { results } = await db.prepare(`SELECT j.id, json_extract(j.ai_analysis,'$.techStack') AS stack FROM jobs j WHERE ${where}
    ORDER BY j.posted_at DESC, j.id DESC`).bind(...bindings).all<{ id: number; stack: string | null }>();
  const scored = results.map(row => {
    let stack: unknown = [];
    try { stack = JSON.parse(row.stack ?? "[]"); } catch { /* no skills */ }
    return { id: row.id, score: bestResumeMatch(jdSkillNames(stack), resumes)?.score ?? -1 };
  });
  return scored.sort((a, b) => b.score - a.score).slice(offset, offset + size).map(row => row.id);
}

/** One page of accepted jobs for the dashboard, with headline stats and the latest run. */
export async function listJobs(db: D1Database, url: URL) {
  const query = jobQuery(url, new Date(), await searchProfile(db));
  const count = await db.prepare(`SELECT COUNT(*) AS total FROM jobs j WHERE ${query.where}`)
    .bind(...query.bindings).first<{ total: number }>();
  const pages = pagination(count?.total ?? 0, query.page);
  const resumes = await matchResumes(db);
  const sort = url.searchParams.get("sort") === "match" ? "match" : "newest";
  let rows: Record<string, unknown>[];
  if (sort === "match") {
    const ids = await matchOrderedIds(db, query.where, query.bindings, resumes, pages.offset, pages.pageSize);
    const { results } = await db.prepare(`SELECT ${JOB_COLUMNS} WHERE j.id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(ids)).all<Record<string, unknown>>();
    const byId = new Map(results.map(row => [row.id, row]));
    rows = ids.flatMap(id => { const row = byId.get(id); return row ? [row] : []; });
  } else {
    rows = (await db.prepare(`SELECT ${JOB_COLUMNS} WHERE ${query.where}
    ORDER BY j.posted_at DESC, j.id DESC LIMIT ?${query.bindings.length+1} OFFSET ?${query.bindings.length+2}`)
      .bind(...query.bindings, pages.pageSize, pages.offset).all<Record<string, unknown>>()).results;
  }
  const stats = await db.prepare(`SELECT COUNT(*) AS total, COUNT(DISTINCT company) AS companies,
    COALESCE(SUM(CASE WHEN ${todayJobCondition("?2", "?3")} THEN 1 ELSE 0 END),0) AS new_today
    FROM jobs j WHERE posted_at > ?1 AND ai_policy=?4 AND json_extract(ai_analysis,'$.accepted')=1
      AND (?5=1 OR j.publication_verified=1 OR j.freshness<>'baseline') AND ${query.scope}`)
    .bind(query.bindings[0], query.today.start, query.today.end, AI_POLICY, Number(query.includesBaseline)).first();
  const latestRun = await db.prepare("SELECT * FROM scrape_runs ORDER BY started_at DESC LIMIT 1").first();
  const pending = await db.prepare("SELECT COUNT(*) AS total FROM jobs WHERE ai_policy IS NULL OR ai_policy<>?1").bind(AI_POLICY).first<{ total: number }>();
  return {
    jobs: rows.map(row => ({ ...row, classification: readAnalysis(row.ai_analysis, String(row.description || ""), String(row.location || "")),
      match: bestResumeMatch(stackOf(row.ai_analysis), resumes) })),
    sort, resumeCount: resumes.length, stats, latestRun, pagination: pages, today: query.today, pendingReview: pending?.total ?? 0,
  };
}

/** Totals for the MCP `get_job_stats` tool. */
export async function jobStats(db: D1Database) {
  const stats = await db.prepare(`SELECT COUNT(*) AS jobs, COUNT(DISTINCT company) AS companies,
    COUNT(DISTINCT source_id) AS sources FROM jobs`).first();
  const latest = await db.prepare("SELECT * FROM scrape_runs ORDER BY started_at DESC LIMIT 1").first();
  return { ...stats, latest };
}
