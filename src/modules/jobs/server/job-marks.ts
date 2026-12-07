import { AppError } from "@/shared/lib/errors";
import type { HiddenReason } from "../domain/marks";

export type MarkChange = { seen?: boolean; hidden?: boolean; reason?: HiddenReason | null };

/** Record that a job was seen and/or hide or unhide it. Keyed by the job's dedupe key. */
export async function markJob(db: D1Database, jobId: number, change: MarkChange, now = new Date()) {
  const job = await db.prepare("SELECT dedupe_key FROM jobs WHERE id=?1").bind(jobId).first<{ dedupe_key: string }>();
  if (!job) throw new AppError(404, "职位不存在或已过期");
  const at = now.toISOString();
  const seen = change.seen === undefined ? null : change.seen ? at : "";
  const hidden = change.hidden === undefined ? null : change.hidden ? at : "";
  // "" clears a field, NULL keeps it (CASE below), a timestamp sets it once.
  await db.prepare(`INSERT INTO job_marks(job_key,seen_at,hidden_at,hidden_reason,updated_at)
    VALUES(?1,NULLIF(?2,''),NULLIF(?3,''),CASE WHEN ?3<>'' THEN ?4 END,?5)
    ON CONFLICT(job_key) DO UPDATE SET
      seen_at=CASE WHEN ?2 IS NULL THEN seen_at WHEN ?2='' THEN NULL ELSE COALESCE(seen_at,?2) END,
      hidden_at=CASE WHEN ?3 IS NULL THEN hidden_at WHEN ?3='' THEN NULL ELSE COALESCE(hidden_at,?3) END,
      hidden_reason=CASE WHEN ?3 IS NULL THEN hidden_reason WHEN ?3='' THEN NULL ELSE ?4 END,
      updated_at=?5`).bind(job.dedupe_key, seen, hidden, change.reason ?? null, at).run();
  return db.prepare("SELECT seen_at, hidden_at, hidden_reason FROM job_marks WHERE job_key=?1").bind(job.dedupe_key)
    .first<{ seen_at: string | null; hidden_at: string | null; hidden_reason: string | null }>();
}
