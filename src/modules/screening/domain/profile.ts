import type { CareerLevel } from "./classification";
import type { CoarseFilter } from "./defaults";

/**
 * Crawl settings: what is collected and how long it is kept. The crawl scope itself is fixed
 * (China and the US, every level); the AI labels every job and which jobs are shown is a
 * homepage filter (the jobs module's default view), so these settings never change AI decisions
 * except through the local technical/keyword rules. Stored with the screening settings (same version).
 */
export const profileCountries = { CN: "中国", US: "美国" } as const;
export type ProfileCountry = keyof typeof profileCountries;
export type SearchProfile = {
  /** Locally drop jobs that are clearly non-technical or show no technical duties. */
  technicalOnly: boolean;
  /** Title or JD must contain at least one (empty = no requirement). */
  requiredKeywords: string[];
  /** Title or JD containing any of these is dropped. */
  excludedKeywords: string[];
  /** Extra words that count as technical duties for `technicalOnly`. */
  extraTechnicalKeywords: string[];
  retentionDays: number;
  undatedLimit: number;
};

/** Levels whose cues move a candidate up the review queue (reviewed first when the budget is short). */
export const EARLY_CAREER_LEVELS: CareerLevel[] = ["internship", "new_grad", "junior"];
export const DEFAULT_PROFILE: SearchProfile = {
  technicalOnly: true, requiredKeywords: [], excludedKeywords: [], extraTechnicalKeywords: [], retentionDays: 7, undatedLimit: 50,
};
export const KEYWORD_FIELDS = ["requiredKeywords", "excludedKeywords", "extraTechnicalKeywords"] as const;
export type KeywordField = typeof KEYWORD_FIELDS[number];
export const KEYWORD_LIMITS = { count: 50, length: 80 } as const;
export const RETENTION_DAYS = { min: 1, max: 30 } as const;
export const UNDATED_LIMIT = { min: 0, max: 200 } as const;

export class ProfileInputError extends Error {}
const invalid = (message: string): never => { throw new ProfileInputError(message); };
const integerIn = (value: unknown, { min, max }: { min: number; max: number }) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

export function parseProfile(value: unknown): SearchProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid("抓取设置格式无效");
  const p = value as Record<string, unknown>;
  if (Object.keys(p).some(key => !Object.hasOwn(DEFAULT_PROFILE, key))) return invalid("抓取设置含有未知字段");
  if (typeof p.technicalOnly !== "boolean") return invalid("技术岗位预筛开关必须为布尔值");
  const keywords = {} as Record<KeywordField, string[]>;
  for (const field of KEYWORD_FIELDS) {
    const input = p[field];
    if (!Array.isArray(input) || input.length > KEYWORD_LIMITS.count || input.some(v => typeof v !== "string" || !v.trim() || v.length > KEYWORD_LIMITS.length))
      return invalid(`每组关键词最多 ${KEYWORD_LIMITS.count} 个，每个最多 ${KEYWORD_LIMITS.length} 字符`);
    keywords[field] = [...new Set((input as string[]).map(v => v.trim()))];
  }
  if (!integerIn(p.retentionDays, RETENTION_DAYS)) return invalid(`保留天数必须是 ${RETENTION_DAYS.min}–${RETENTION_DAYS.max} 的整数`);
  if (!integerIn(p.undatedLimit, UNDATED_LIMIT)) return invalid(`无日期职位上限必须是 ${UNDATED_LIMIT.min}–${UNDATED_LIMIT.max} 的整数`);
  return { technicalOnly: p.technicalOnly, ...keywords, retentionDays: p.retentionDays as number, undatedLimit: p.undatedLimit as number };
}

/**
 * Settings saved before the profile held keywords and the technical switch kept them as
 * separate "coarse" settings. A stored profile without those fields takes them from there.
 */
export function legacyProfileFields(coarseJson: string | null | undefined): Partial<SearchProfile> {
  try {
    const c = coarseJson ? JSON.parse(coarseJson) as Partial<CoarseFilter> : {};
    const fields: Partial<SearchProfile> = {};
    for (const field of KEYWORD_FIELDS) if (Array.isArray(c[field])) fields[field] = c[field];
    if (typeof c.rejectNonTechnical === "boolean" || typeof c.requireTechnicalSignals === "boolean") fields.technicalOnly = c.rejectNonTechnical !== false || c.requireTechnicalSignals !== false;
    return fields;
  } catch { return {}; }
}

/**
 * Stored JSON may predate a field, still carry the old scope fields (countries, levels, categories,
 * years — now the homepage default view) or be hand-edited: unknown fields are ignored, gaps come
 * from the legacy coarse settings and the defaults, and an invalid value falls back entirely.
 */
export function readProfile(json: string | null | undefined, legacyCoarseJson?: string | null): SearchProfile {
  try {
    const stored = json ? JSON.parse(json) as Record<string, unknown> : {};
    const known = Object.fromEntries(Object.entries(stored).filter(([key]) => Object.hasOwn(DEFAULT_PROFILE, key)));
    return parseProfile({ ...DEFAULT_PROFILE, ...legacyProfileFields(legacyCoarseJson), ...known });
  } catch { return DEFAULT_PROFILE; }
}

const DAY = 86_400_000;
/** Jobs posted at or before this instant are expired. */
export const retentionCutoff = (profile: SearchProfile, now: number) => now - profile.retentionDays * DAY;
export const retentionMs = (profile: SearchProfile) => profile.retentionDays * DAY;

/**
 * The local first round (free, before the AI). Only rules that are certain remain: work
 * locations clearly outside China and the US, clearly non-technical roles (`technicalOnly`)
 * and the keywords. Level is never a local rule: the AI labels it and the homepage filters on it.
 */
export function coarseFor(profile: SearchProfile): CoarseFilter {
  return {
    rejectSeniorTitles: false,
    rejectForeignLocations: true,
    rejectNonTechnical: profile.technicalOnly,
    requireTechnicalSignals: profile.technicalOnly,
    requireEarlyCareerSignals: false,
    maxRequiredYears: null,
    requiredKeywords: profile.requiredKeywords,
    excludedKeywords: profile.excludedKeywords,
    extraTechnicalKeywords: profile.extraTechnicalKeywords,
  };
}
