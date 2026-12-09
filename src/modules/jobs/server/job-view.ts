import { DEFAULT_VIEW, parseView, readView, type JobView } from "@/modules/jobs/domain/view";

/** The saved homepage default view (one row; seeded from the old search profile by migration 0021). */
export async function defaultJobView(db: D1Database): Promise<JobView> {
  const row = await db.prepare("SELECT view_json FROM job_view_settings WHERE id=1").first<{ view_json: string }>();
  return row ? readView(row.view_json) : DEFAULT_VIEW;
}

/** Saves the default view. Throws ViewInputError for invalid input. */
export async function saveDefaultJobView(db: D1Database, payload: unknown): Promise<JobView> {
  const view = parseView(payload), now = new Date().toISOString();
  await db.prepare(`INSERT INTO job_view_settings(id,view_json,updated_at) VALUES(1,?1,?2)
    ON CONFLICT(id) DO UPDATE SET view_json=excluded.view_json,updated_at=excluded.updated_at`).bind(JSON.stringify(view), now).run();
  return view;
}
