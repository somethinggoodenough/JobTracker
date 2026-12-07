import { AppError } from "@/shared/lib/errors";
import { recoverStaleSync, SYNC_HEARTBEAT_SOURCE } from "./lifecycle";

const RUNS_PAGE_SIZE = 20;

/** Latest run with per-source progress; finishes a run whose process died. */
export async function syncProgress(db: D1Database) {
  let run = await db.prepare("SELECT * FROM scrape_runs ORDER BY id DESC LIMIT 1")
    .first<{ id: number; status: string }>();
  if (run && ["running", "cancelling"].includes(run.status) && await recoverStaleSync(db, run.id)) {
    run = await db.prepare("SELECT * FROM scrape_runs WHERE id=?1").bind(run.id).first<{ id: number; status: string }>();
  }
  const sources = run ? await db.prepare(`SELECT * FROM scrape_source_progress
    WHERE run_id=?1 AND source_id<>?2 ORDER BY source_id`).bind(run.id, SYNC_HEARTBEAT_SOURCE).all() : { results: [] };
  return { run, sources: sources.results, checkedAt: new Date().toISOString() };
}

export async function listRuns(db: D1Database, requestedPage: number) {
  const requested = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const count = await db.prepare("SELECT COUNT(*) AS total FROM scrape_runs").first<{total:number}>();
  const total = count?.total ?? 0, totalPages = Math.max(1, Math.ceil(total / RUNS_PAGE_SIZE)), page = Math.min(requested, totalPages);
  const rows = await db.prepare(`SELECT * FROM scrape_runs ORDER BY id DESC LIMIT ${RUNS_PAGE_SIZE} OFFSET ?1`).bind((page-1)*RUNS_PAGE_SIZE).all();
  return { runs: rows.results, pagination: { page, pageSize: RUNS_PAGE_SIZE, total, totalPages } };
}

/** Request cancellation; the owning sync request polls the flag and aborts its own I/O. */
export async function cancelRun(db: D1Database, runId: number) {
  await db.prepare("UPDATE scrape_runs SET status='cancelling' WHERE id=?1 AND status='running'").bind(runId).run();
  const run = await db.prepare("SELECT id,status FROM scrape_runs WHERE id=?1").bind(runId).first<{ id: number; status: string }>();
  if (!run) throw new AppError(404, "同步任务不存在");
  return { ok: true, runId: run.id, status: run.status };
}
