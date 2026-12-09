/**
 * DeepSeek peak hours. Requests outside them are billed at the off-peak rate (about half).
 * Windows are UTC "HH:MM-HH:MM" on weekdays (Monday–Friday); weekends are off-peak all day.
 * The default follows reports of the current schedule (Beijing 9:00–12:00 and 14:00–18:00);
 * check DeepSeek's pricing page and adjust the windows on the settings page if it changes.
 */
export const DEFAULT_PEAK_WINDOWS = ["01:00-04:00", "06:00-10:00"] as const;
export const MAX_PEAK_WINDOWS = 6;
const WINDOW = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]|24):([0-5]\d)$/;
const DAY = 86_400_000, MINUTE = 60_000;

type Span = { start: number; end: number }; // minutes after UTC midnight
function span(window: string): Span {
  const match = WINDOW.exec(window);
  if (!match) throw new Error(`高峰时段格式应为 HH:MM-HH:MM（UTC）：${window}`);
  const start = Number(match[1]) * 60 + Number(match[2]), end = Number(match[3]) * 60 + Number(match[4]);
  if (end > 24 * 60 || end <= start) throw new Error(`高峰时段需在同一天内，且结束晚于开始：${window}`);
  return { start, end };
}

/** Validated, sorted windows. Throws with a message for the settings page. */
export function parsePeakWindows(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_PEAK_WINDOWS || value.some(item => typeof item !== "string")) throw new Error(`高峰时段最多 ${MAX_PEAK_WINDOWS} 段`);
  const windows = [...new Set((value as string[]).map(item => item.trim()))];
  windows.forEach(span);
  return windows.sort();
}
/** Stored JSON; invalid or missing falls back to the default windows. */
export function readPeakWindows(json: string | null | undefined): string[] {
  try { return parsePeakWindows(JSON.parse(json ?? "")); } catch { return [...DEFAULT_PEAK_WINDOWS]; }
}

const weekday = (at: Date) => { const day = at.getUTCDay(); return day >= 1 && day <= 5; };
const minuteOfDay = (at: Date) => at.getUTCHours() * 60 + at.getUTCMinutes();
const midnight = (at: Date) => Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());

export function isPeak(at: Date, windows: readonly string[]): boolean {
  if (!weekday(at)) return false;
  const minute = minuteOfDay(at);
  return windows.map(span).some(({ start, end }) => minute >= start && minute < end);
}

/** The next instant (≥ at) that is off-peak. */
export function nextOffPeak(at: Date, windows: readonly string[]): Date {
  let time = at.getTime();
  for (let guard = 0; guard < 20 && isPeak(new Date(time), windows); guard++) {
    const now = new Date(time), minute = minuteOfDay(now);
    const current = windows.map(span).filter(({ start, end }) => minute >= start && minute < end);
    time = midnight(now) + Math.max(...current.map(({ end }) => end)) * MINUTE;
  }
  return new Date(time);
}

/** The next instant (> at, within a week) when a peak window starts; null without windows. */
export function nextPeakStart(at: Date, windows: readonly string[]): Date | null {
  const spans = windows.map(span).sort((a, b) => a.start - b.start);
  if (!spans.length) return null;
  for (let day = 0; day < 8; day++) {
    const base = midnight(at) + day * DAY;
    if (!weekday(new Date(base))) continue;
    for (const { start } of spans) if (base + start * MINUTE > at.getTime()) return new Date(base + start * MINUTE);
  }
  return null;
}
