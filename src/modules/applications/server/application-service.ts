import { AppError } from "@/shared/lib/errors";
import { pagination } from "@/modules/jobs";
import { AI_POLICY } from "@/modules/screening/domain/classification";
import { ApplicationInputError, isApplicationStatus, nextStageDetail, readApplicationResume, type ApplicationRecord, type applicationInput } from "../domain/types";
import { applicationDetail } from "./application-repository";
import { byUrgency, followUpFor, type FollowUp, type FollowUpInput } from "../domain/follow-up";
import { selectedApplicationResume } from "./resume-snapshot";

const EXPIRED = "该职位已过期，请刷新职位列表";
const BOARD_LIMIT = 500;

export async function listApplications(db: D1Database, url: URL) {
  const search = (url.searchParams.get("q") || "").trim().slice(0, 200);
  const status = url.searchParams.get("status") || "";
  if (status && !isApplicationStatus(status)) throw new ApplicationInputError("无效的申请状态");
  const where = "(?1='' OR instr(lower(company),lower(?1))>0 OR instr(lower(title),lower(?1))>0 OR instr(lower(email),lower(?1))>0) AND (?2='' OR status=?2)";
  const count = await db.prepare(`SELECT COUNT(*) AS total FROM applications WHERE ${where}`).bind(search, status).first<{ total: number }>();
  // board=1: every record on one page (the kanban); a personal tracker stays well below the cap.
  const board = url.searchParams.get("board") === "1";
  const page = Number(url.searchParams.get("page")) || 1;
  const pages = board ? { page: 1, pageSize: BOARD_LIMIT, total: count?.total ?? 0, totalPages: 1, offset: 0 }
    : pagination(count?.total ?? 0, Number.isSafeInteger(page) ? Math.max(1, page) : 1);
  const rows = await db.prepare(`SELECT id,original_job_id,company,title,location,canonical_url,apply_url,source_name,
    resume,resume_id,resume_snapshot,email,applied_at,status,status_at,stage_detail,version,created_at,updated_at FROM applications WHERE ${where}
    ORDER BY updated_at DESC,id DESC LIMIT ?3 OFFSET ?4`).bind(search, status, pages.pageSize, pages.offset).all<{ resume_snapshot: string | null }>();
  return { applications: rows.results.map(row => ({ ...row, resume_snapshot: readApplicationResume(row.resume_snapshot) })), pagination: pages, now: new Date().toISOString() };
}

/**
 * Track a job: snapshot it into applications (idempotent by canonical URL / job key).
 * `resumeId` (the job list's recommended resume) is attached only to a newly created record.
 */
export async function createApplication(db: D1Database, jobId: number, resumeId: number | null = null) {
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
  const created = results[0].meta.changes === 1;
  if (created && resumeId !== null) {
    const current = await db.prepare("SELECT version FROM resumes WHERE id=?1").bind(resumeId).first<{ version: number }>();
    const snapshot = current && await selectedApplicationResume(db, { changed: true, id: resumeId, version: current.version });
    if (snapshot) await db.prepare("UPDATE applications SET resume_id=?2,resume_snapshot=?3 WHERE id=?1 AND resume_id IS NULL")
      .bind(id, resumeId, JSON.stringify(snapshot)).run();
  }
  return { ...await applicationDetail(db, id), created };
}

/**
 * Save profile fields. A status change, or a new interview round within the same status, appends
 * to the timeline; a status-time edit alone amends the latest event.
 */
export async function updateApplication(db: D1Database, id: number, input: ReturnType<typeof applicationInput>) {
  const previous = await db.prepare("SELECT status,status_at,stage_detail,version FROM applications WHERE id=?1").bind(id).first<ApplicationRecord>();
  if (!previous) throw new AppError(404, "申请记录不存在");
  if (previous.version !== input.version) throw new AppError(409, "此记录已在其他窗口更新，请重新打开后再编辑");
  const snapshot = await selectedApplicationResume(db, input.resumeChoice);
  const detail = nextStageDetail(previous, input.status, input.stageDetail);
  const now = new Date().toISOString(), token = crypto.randomUUID();
  const statements = [db.prepare(`UPDATE applications SET resume=?2,email=?3,applied_at=?4,status=?5,status_at=?6,
    updated_at=?7,version=version+1,mutation_token=?8,
    follow_up_snoozed_until=CASE WHEN status<>?5 THEN NULL ELSE follow_up_snoozed_until END,
    resume_id=CASE WHEN ?10=1 THEN ?11 ELSE resume_id END,
    resume_snapshot=CASE WHEN ?10=1 THEN ?12 ELSE resume_snapshot END,
    stage_detail=?14
    WHERE id=?1 AND version=?9 AND (?10=0 OR ?11 IS NULL OR EXISTS(SELECT 1 FROM resumes WHERE id=?11 AND version=?13))`)
    .bind(id, input.resume, input.email, input.appliedAt, input.status, input.statusAt, now, token, input.version,
      input.resumeChoice.changed ? 1 : 0, input.resumeChoice.id, snapshot ? JSON.stringify(snapshot) : null, input.resumeChoice.version, detail)];
  if (previous.status !== input.status || (previous.stage_detail ?? null) !== detail) {
    statements.push(db.prepare(`INSERT INTO application_events (application_id,status,reached_at,recorded_at,detail)
      SELECT id,status,status_at,?2,stage_detail FROM applications WHERE id=?1 AND mutation_token=?3`).bind(id, now, token));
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

type FollowUpRow = FollowUpInput & { id: number; company: string; title: string };

/** Applications that need attention now (see domain/follow-up.ts), most urgent first. */
export async function listFollowUps(db: D1Database, now = new Date()) {
  const { results } = await db.prepare(`SELECT id,company,title,status,created_at,status_at,applied_at,follow_up_snoozed_until
    FROM applications WHERE status IN ('saved','applied','screening','oa','interview')`).all<FollowUpRow>();
  const items = results.flatMap(row => {
    const followUp = followUpFor(row, now);
    return followUp ? [{ id: row.id, company: row.company, title: row.title, status: row.status, ...followUp }] : [];
  });
  return { followUps: items.sort((a: FollowUp, b: FollowUp) => byUrgency(a, b)) };
}

/** "Remind me later": hide an application from the follow-up list for a few days. */
export async function snoozeFollowUp(db: D1Database, id: number, days: number, now = new Date()) {
  if (!Number.isInteger(days) || days < 1 || days > 30) throw new AppError(400, "提醒间隔必须是 1–30 天");
  const until = new Date(now.getTime() + days * 86_400_000).toISOString();
  const result = await db.prepare("UPDATE applications SET follow_up_snoozed_until=?2 WHERE id=?1").bind(id, until).run();
  if (!result.meta.changes) throw new AppError(404, "申请记录不存在");
  return { id, snoozedUntil: until };
}
