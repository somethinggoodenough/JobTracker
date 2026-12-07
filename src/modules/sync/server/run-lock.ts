import { createSyncControl } from "@/shared/lib/cancellation";
import { SYNC_HEARTBEAT_INTERVAL_MS, SYNC_HEARTBEAT_SOURCE } from "./lifecycle";

/**
 * Atomically create a running scrape_runs row (with its heartbeat progress row) unless
 * another run is still active. A run older than the stale window no longer blocks.
 */
export async function startRun(db: D1Database, options: { now: string; startedAt: number; sourcesTotal: number; runTimeoutMs: number }) {
  const [run] = await db.batch([
    db.prepare(`INSERT INTO scrape_runs (status, started_at, sources_total, jobs_deleted)
      SELECT 'running', ?1, ?2, 0 WHERE NOT EXISTS (
        SELECT 1 FROM scrape_runs WHERE status IN ('running','cancelling') AND started_at > ?3
      )`).bind(options.now, options.sourcesTotal,
      new Date(options.startedAt - Math.max(50 * 60_000, options.runTimeoutMs + 5 * 60_000)).toISOString()),
    db.prepare(`INSERT INTO scrape_source_progress(run_id,source_id,name,url,stage,updated_at)
      SELECT last_insert_rowid(),?1,'同步进程心跳','/','success',?2 WHERE changes()=1`)
      .bind(SYNC_HEARTBEAT_SOURCE, options.now),
  ]);
  if (!run.meta.changes) throw new Error("另一次同步仍在进行，请稍后再试");
  return Number(run.meta.last_row_id);
}

/**
 * Poll the run row: abort when another request asked to cancel, and refresh the
 * heartbeat so a crashed process can be detected (see recoverStaleSync).
 */
export function runControl(db: D1Database, runId: number, startedAt: number) {
  let nextHeartbeat = startedAt;
  return createSyncControl(async () => {
    const row = await db.prepare("SELECT status FROM scrape_runs WHERE id=?1").bind(runId).first<{ status: string }>();
    if (row?.status !== "running") return true;
    if (Date.now() >= nextHeartbeat) {
      await db.prepare(`UPDATE scrape_source_progress SET updated_at=?3 WHERE run_id=?1 AND source_id=?2
        AND EXISTS (SELECT 1 FROM scrape_runs WHERE id=?1 AND status='running')`)
        .bind(runId, SYNC_HEARTBEAT_SOURCE, new Date().toISOString()).run();
      nextHeartbeat = Date.now() + SYNC_HEARTBEAT_INTERVAL_MS;
    }
    return false;
  });
}
