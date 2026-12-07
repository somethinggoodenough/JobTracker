const DAY = 86_400_000;

/**
 * 7-day retention and cache expiry, run at the start of every sync. Returns the number
 * of jobs deleted. Undated jobs are retained from their first discovery.
 */
export async function purgeExpired(db: D1Database, now: string, cutoff: number) {
  const [, deleted] = await db.batch([
    db.prepare("UPDATE jobs SET posted_at=first_seen_at WHERE publication_verified=0 AND posted_at<>first_seen_at"),
    db.prepare("DELETE FROM jobs WHERE posted_at <= ?").bind(new Date(cutoff).toISOString()),
    db.prepare("DELETE FROM job_candidates WHERE expires_at<=?").bind(now),
    db.prepare("UPDATE job_candidates SET claim_run_id=NULL WHERE claim_run_id IS NOT NULL"),
    db.prepare("DELETE FROM crawl_details WHERE expires_at<=?").bind(Date.now()),
    db.prepare("DELETE FROM source_postings WHERE last_seen_at<?").bind(new Date(Date.parse(now) - 90 * DAY).toISOString()),
    // Seen/hidden marks outlive their job for a while (it may be re-crawled), then go.
    db.prepare("DELETE FROM job_marks WHERE updated_at<?1 AND job_key NOT IN (SELECT dedupe_key FROM jobs)").bind(new Date(Date.parse(now) - 60 * DAY).toISOString()),
  ]);
  return deleted.meta.changes ?? 0;
}
