import { AI_POLICY } from "@/modules/screening/domain/classification";
import { techTags } from "@/shared/lib/tech-tags";
import { jobQuery } from "./job-query";
import { searchProfile } from "@/modules/screening";

const ROWS_PER_INSERT = 30; // 3 bindings per row; D1 allows 100 per statement

/**
 * Rebuild job_tags from the technology stacks AI extracted for accepted jobs. Runs at the end
 * of every sync (and after migrations); tags are display-independent, so a short lag while a
 * sync is running only affects filtering.
 */
export async function refreshJobTags(db: D1Database) {
  const { results } = await db.prepare(`SELECT id, json_extract(ai_analysis,'$.techStack') AS stack FROM jobs
    WHERE ai_policy=?1 AND json_extract(ai_analysis,'$.accepted')=1`).bind(AI_POLICY).all<{ id: number; stack: string | null }>();
  const rows: [number, string, string][] = [];
  for (const { id, stack } of results) {
    let names: unknown[] = [];
    try { names = (JSON.parse(stack ?? "[]") as { name?: unknown }[]).map(item => item?.name); } catch { /* malformed analysis: no tags */ }
    for (const tag of techTags(names)) rows.push([id, tag.key, tag.label]);
  }
  const statements = [db.prepare("DELETE FROM job_tags")];
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    const chunk = rows.slice(i, i + ROWS_PER_INSERT);
    statements.push(db.prepare(`INSERT OR IGNORE INTO job_tags(job_id,tag_key,label) VALUES ${chunk.map((_, j) => `(?${j*3+1},?${j*3+2},?${j*3+3})`).join(",")}`)
      .bind(...chunk.flat()));
  }
  await db.batch(statements);
  return { jobs: results.length, tags: rows.length };
}

/** Most common tags among the jobs matching the current filters (tag filters included). */
export async function jobTagFacets(db: D1Database, url: URL) {
  const query = jobQuery(url, new Date(), await searchProfile(db));
  const { results } = await db.prepare(`SELECT jt.tag_key AS key, MIN(jt.label) AS label, COUNT(*) AS count
    FROM job_tags jt JOIN jobs j ON j.id=jt.job_id WHERE ${query.where}
    GROUP BY jt.tag_key ORDER BY count DESC, label LIMIT 40`).bind(...query.bindings).all<{ key: string; label: string; count: number }>();
  return results;
}
