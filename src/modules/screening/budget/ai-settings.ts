import { DEFAULT_PEAK_WINDOWS, parsePeakWindows, readPeakWindows } from "./peak";

export const DEFAULT_DAILY_AI_LIMIT = 100;
export const MAX_DAILY_AI_LIMIT = 1_000_000;
export type AiSettings = { dailyLimit: number | null; offPeakOnly: boolean; peakWindows: string[]; updatedAt: string };
export { DEFAULT_PEAK_WINDOWS };

export function parseDailyLimit(payload: unknown): number | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)
    || Object.keys(payload).length !== 1 || !("dailyLimit" in payload)) throw new Error("请提供每日 AI 筛选额度");
  const value = (payload as { dailyLimit: unknown }).dailyLimit;
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > MAX_DAILY_AI_LIMIT)
    throw new Error(`每日额度必须是 0–${MAX_DAILY_AI_LIMIT} 的整数，或选择不设上限`);
  return value;
}

/** `{ offPeakOnly, peakWindows }`: review only outside peak hours, and the peak windows (UTC, weekdays). */
export function parseOffPeak(payload: unknown): { offPeakOnly: boolean; peakWindows: string[] } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("请提供错峰审核设置");
  const p = payload as Record<string, unknown>;
  if (Object.keys(p).some(key => key !== "offPeakOnly" && key !== "peakWindows") || typeof p.offPeakOnly !== "boolean") throw new Error("请提供错峰审核设置");
  return { offPeakOnly: p.offPeakOnly, peakWindows: parsePeakWindows(p.peakWindows) };
}

/** A save changes either the daily limit or the off-peak settings. Throws with a message for the page. */
export function parseAiSettingsInput(payload: unknown): { dailyLimit: number | null } | { offPeakOnly: boolean; peakWindows: string[] } {
  if (payload && typeof payload === "object" && !Array.isArray(payload) && "dailyLimit" in payload) return { dailyLimit: parseDailyLimit(payload) };
  return parseOffPeak(payload);
}

type Row = { daily_limit: number | null; off_peak_only: number; peak_windows: string; updated_at: string };
const fromRow = (row: Row): AiSettings => ({ dailyLimit: row.daily_limit, offPeakOnly: !!row.off_peak_only, peakWindows: readPeakWindows(row.peak_windows), updatedAt: row.updated_at });

export async function aiSettings(db: D1Database): Promise<AiSettings> {
  const row = await db.prepare("SELECT daily_limit,off_peak_only,peak_windows,updated_at FROM ai_settings WHERE id=?1").bind(1).first<Row>();
  if (!row) throw new Error("AI 额度设置未初始化，请先应用数据库迁移");
  return fromRow(row);
}

export async function saveAiSettings(db: D1Database, payload: unknown): Promise<AiSettings> {
  const input = parseAiSettingsInput(payload), updatedAt = new Date().toISOString();
  const statement = "dailyLimit" in input
    ? db.prepare("UPDATE ai_settings SET daily_limit=?1,updated_at=?2 WHERE id=1 RETURNING daily_limit,off_peak_only,peak_windows,updated_at").bind(input.dailyLimit, updatedAt)
    : db.prepare("UPDATE ai_settings SET off_peak_only=?1,peak_windows=?2,updated_at=?3 WHERE id=1 RETURNING daily_limit,off_peak_only,peak_windows,updated_at")
      .bind(input.offPeakOnly ? 1 : 0, JSON.stringify(input.peakWindows), updatedAt);
  const row = await statement.first<Row>();
  if (!row) throw new Error("AI 额度设置未初始化，请先应用数据库迁移");
  return fromRow(row);
}
