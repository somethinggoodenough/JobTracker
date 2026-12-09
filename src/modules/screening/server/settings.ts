import { DEFAULT_SCREENING, type ScreeningRules } from "../domain/defaults";
import { coarseFor, parseProfile, ProfileInputError, readProfile } from "../domain/profile";
import { renderPrompt } from "../domain/prompt";
/** `coarse` is derived from `profile` (the first screening round); it is returned for display and tests, never saved on its own. */
export type ScreeningSettings = ScreeningRules & { version: number; updatedAt: string };
export class ScreeningInputError extends Error {}
export class ScreeningConflictError extends Error {}
const invalid = (message: string): never => { throw new ScreeningInputError(message); };
export const AI_PROMPT_MAX = 16000;

/** A save changes the AI prompt, the search profile, or both; omitted parts keep their stored value. */
export function parseScreeningInput(payload: unknown): { aiPrompt?: string; profile?: ScreeningRules["profile"]; version: number } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return invalid("筛选设置格式无效");
  const p = payload as Record<string, unknown>;
  if (Object.keys(p).some(k => !["aiPrompt", "profile", "version"].includes(k)) || !Number.isSafeInteger(p.version) || Number(p.version) < 1) return invalid("请提供有效的设置版本");
  if (p.aiPrompt === undefined && p.profile === undefined) return invalid("没有要保存的设置");
  if (p.aiPrompt !== undefined && (typeof p.aiPrompt !== "string" || !p.aiPrompt.trim() || p.aiPrompt.length > AI_PROMPT_MAX)) return invalid(`AI prompt 不能为空，且最多 ${AI_PROMPT_MAX} 个字符`);
  let profile: ScreeningRules["profile"] | undefined;
  if (p.profile !== undefined) {
    try { profile = parseProfile(p.profile); }
    catch (error) { return invalid(error instanceof ProfileInputError ? error.message : "求职偏好格式无效"); }
  }
  return { ...(typeof p.aiPrompt === "string" ? { aiPrompt: p.aiPrompt.trim() } : {}), ...(profile ? { profile } : {}), version: Number(p.version) };
}

// Before the search profile existed the default prompt was stored as plain text. That text is
// exactly the template rendered with the default profile; read it back as the template so
// the profile's placeholders apply.
const LEGACY_DEFAULT_PROMPT = renderPrompt(DEFAULT_SCREENING.aiPrompt);
const storedPrompt = (value: string | null) => value === null || !value.trim() || value.trim() === LEGACY_DEFAULT_PROMPT.trim() ? DEFAULT_SCREENING.aiPrompt : value;

type Row = { coarse_json: string | null; ai_prompt: string | null; profile_json: string | null; version: number; updated_at: string };
const fromRow = (row: Row): ScreeningSettings => {
  const profile = readProfile(row.profile_json, row.coarse_json);
  return { coarse: coarseFor(profile), aiPrompt: storedPrompt(row.ai_prompt), profile, version: row.version, updatedAt: row.updated_at };
};

export async function screeningSettings(db: D1Database): Promise<ScreeningSettings> {
  const row = await db.prepare("SELECT coarse_json,ai_prompt,profile_json,version,updated_at FROM screening_settings WHERE id=1").first<Row>();
  if (!row) throw new Error("筛选设置未初始化，请先应用数据库迁移");
  return fromRow(row);
}
/** Just the search profile, for list queries and retention. */
export async function searchProfile(db: D1Database) {
  const row = await db.prepare("SELECT profile_json,coarse_json FROM screening_settings WHERE id=1").first<{ profile_json: string | null; coarse_json: string | null }>();
  return readProfile(row?.profile_json, row?.coarse_json);
}
export async function saveScreeningSettings(db: D1Database, payload: unknown): Promise<ScreeningSettings> {
  const parsed = parseScreeningInput(payload), updatedAt = new Date().toISOString();
  const current = await screeningSettings(db);
  const profile = parsed.profile ?? current.profile, aiPrompt = parsed.aiPrompt ?? current.aiPrompt;
  // coarse_json mirrors the derived first round (kept for older readers; the profile is the source).
  const row = await db.prepare(`UPDATE screening_settings SET coarse_json=?1,ai_prompt=?2,profile_json=?3,version=version+1,updated_at=?4
    WHERE id=1 AND version=?5 RETURNING coarse_json,ai_prompt,profile_json,version,updated_at`)
    .bind(JSON.stringify(coarseFor(profile)), aiPrompt, JSON.stringify(profile), updatedAt, parsed.version).first<Row>();
  if (!row) throw new ScreeningConflictError("设置已在其他页面更新，请重新加载后再保存");
  // Reconsider failed queued candidates under new preferences without altering daily usage or saved jobs.
  await db.prepare("UPDATE job_candidates SET next_retry_at=?1,last_error=NULL").bind(updatedAt).run();
  return fromRow(row);
}
