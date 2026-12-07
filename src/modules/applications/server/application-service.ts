import { AppError } from "@/shared/lib/errors";
import { pagination } from "@/modules/jobs";
import { AI_POLICY } from "@/modules/screening/domain/classification";
import { ApplicationInputError, isApplicationStatus, readApplicationResume, type ApplicationRecord, type applicationInput } from "../domain/types";
import { applicationDetail } from "./application-repository";
import { selectedApplicationResume } from "./resume-snapshot";

const EXPIRED = "该职位已过期，请刷新职位列表";

export async function listApplications(db: D1Database, url: URL) {
  const search = (url.searchParams.get("q") || "").trim().slice(0, 200);
  const status = url.searchParams.get("status") || "";
  if (status && !isApplicationStatus(status)) throw new ApplicationInputError("无效的申请状态");
  const where = "(?1='' OR instr(lower(company),lower(?1))>0 OR instr(lower(title),lower(?1))>0 OR instr(lower(email),lower(?1))>0) AND (?2='' OR status=?2)";
  const count = await db.prepare(`SELECT COUNT(*) AS total FROM applications WHERE ${where}`).bind(search, status).first<{ total: number }>();
  const page = Number(url.searchParams.get("page")) || 1;
  const pages = pagination(count?.total ?? 0, Number.isSafeInteger(page) ? Math.max(1, page) : 1);
  const rows = await db.prepare(`SELECT id,original_job_id,company,title,location,canonical_url,apply_url,source_name,
    resume,resume_id,resume_snapshot,email,applied_at,status,status_at,version,created_at,updated_at FROM applications WHERE ${where}
    ORDER BY updated_at DESC,id DESC LIMIT ?3 OFFSET ?4`).bind(search, status, pages.pageSize, pages.offset).all<{ resume_snapshot: string | null }>();
  return { applications: rows.results.map(row => ({ ...row, resume_snapshot: readApplicationResume(row.resume_snapshot) })), pagination: pages };
}

/** Track a job: snapshot it into applications (idempotent by canonical URL / job key). */
export async function createApplication(db: D1Database, jobId: number) {
  const now = new Date().toISOString();
  const token = crypto.randomUUID();
  // Use both crawl identities, including after an expired posting is collected again.
  const job = await db.prepare("SELECT canonical_url,dedupe_key FROM jobs WHERE id=?1 AND ai_policy=?2 AND json_extract(ai_analysis,'$.accepted')=1").bind(jobId, AI_POLICY).first<{ canonical_url: string; dedupe_key: string }>();
  if (!job) throw new AppError(404, EXPIRED);
  const results = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO applications
      (original_job_id,job_key,canonical_url,apply_url,company,title,location,description,source_name,status_at,mutation_token,created_at,updated_at,ai_analysis)
      SELECT j.id,j.dedupe_key,j.canonical_url,j.apply_url,j.company,j.title,j.location,j.description,s.name,?2,?3,?2,?2,j.ai_analysis
      FROM jobs j JOIN sources s ON s.id=j.source_id WHERE j.id=?1 AND j.ai_policy=?4`).bind(jobId, now, token, AI_POLICY),
    db.prepare(`INSERT INTO application_events (application_id,status,reached_at,recorded_at)
      SELECT id,status,status_at,created_at FROM applications WHERE (canonical_url=?1 OR job_key=?2)
      AND NOT EXISTS (SELECT 1 FROM application_events WHERE application_id=applications.id)`).bind(job.canonical_url, job.dedupe_key),
    db.prepare("SELECT id FROM applications WHERE canonical_url=?1 OR job_key=?2 LIMIT 1").bind(job.canonical_url, job.dedupe_key),
  ]);
  const id = (results[2].results[0] as { id: number } | undefined)?.id;
  if (!id) throw new AppError(404, EXPIRED);
  return { ...await applicationDetail(db, id), created: results[0].meta.changes === 1 };
}

/** Save profile fields; status changes append to the timeline, status-time edits amend the latest event. */
export async function updateApplication(db: D1Database, id: number, input: ReturnType<typeof applicationInput>) {
  const previous = await db.prepare("SELECT status,status_at,version FROM applications WHERE id=?1").bind(id).first<ApplicationRecord>();
  if (!previous) throw new AppError(404, "申请记录不存在");
  if (previous.version !== input.version) throw new AppError(409, "此记录已在其他窗口更新，请重新打开后再编辑");
  const snapshot = await selectedApplicationResume(db, input.resumeChoice);
  const now = new Date().toISOString(), token = crypto.randomUUID();
  const statements = [db.prepare(`UPDATE applications SET resume=?2,email=?3,applied_at=?4,status=?5,status_at=?6,
    updated_at=?7,version=version+1,mutation_token=?8,
    resume_id=CASE WHEN ?10=1 THEN ?11 ELSE resume_id END,
    resume_snapshot=CASE WHEN ?10=1 THEN ?12 ELSE resume_snapshot END
    WHERE id=?1 AND version=?9 AND (?10=0 OR ?11 IS NULL OR EXISTS(SELECT 1 FROM resumes WHERE id=?11 AND version=?13))`)
    .bind(id, input.resume, input.email, input.appliedAt, input.status, input.statusAt, now, token, input.version,
      input.resumeChoice.changed ? 1 : 0, input.resumeChoice.id, snapshot ? JSON.stringify(snapshot) : null, input.resumeChoice.version)];
  if (previous.status !== input.status) {
    statements.push(db.prepare(`INSERT INTO application_events (application_id,status,reached_at,recorded_at)
      SELECT id,status,status_at,?2 FROM applications WHERE id=?1 AND mutation_token=?3`).bind(id, now, token));
  } else if (previous.status_at !== input.statusAt) {
    statements.push(db.prepare(`UPDATE application_events SET reached_at=?2,recorded_at=?3
      WHERE id=(SELECT MAX(id) FROM application_events WHERE application_id=?1)
      AND EXISTS (SELECT 1 FROM applications WHERE id=?1 AND mutation_token=?4)`).bind(id, input.statusAt, now, token));
  }
  const result = await db.batch(statements);
  if (!result[0].meta.changes) throw new AppError(409, "此记录或所选简历已在其他窗口更新，请刷新后重新选择");
  return applicationDetail(db, id);
}

export async function deleteApplication(db: D1Database, id: number) {
  const result = await db.prepare("DELETE FROM applications WHERE id=?1").bind(id).run();
  if (!result.meta.changes) throw new AppError(404, "申请记录不存在");
}
