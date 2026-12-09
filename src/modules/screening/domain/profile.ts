import { careerLevels, jobCategories, type CareerLevel, type JobCategory } from "./classification";
import type { CoarseFilter } from "./defaults";

/**
 * The user's search scope: which countries, levels and role categories to collect, the
 * keyword and experience limits, and how long jobs are kept. Stored with the screening
 * settings (same version). It is also the first screening round: `coarseFor` turns it into
 * the free local rules that run before the AI.
 */
export const profileCountries = { CN: "中国", US: "美国" } as const;
export type ProfileCountry = keyof typeof profileCountries;
export type SearchProfile = {
  countries: ProfileCountry[];
  /** Empty means any level. The AI labels the level either way. */
  careerLevels: CareerLevel[];
  categories: JobCategory[];
  /** Highest required minimum years of experience let through locally; null = no limit. Ignored when any level or senior is allowed. */
  maxRequiredYears: number | null;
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

export const EARLY_CAREER_LEVELS: CareerLevel[] = ["internship", "new_grad", "junior"];
const ALL_CATEGORIES = Object.keys(jobCategories) as JobCategory[];
export const DEFAULT_PROFILE: SearchProfile = {
  countries: ["CN", "US"], careerLevels: EARLY_CAREER_LEVELS, categories: ALL_CATEGORIES, maxRequiredYears: 2, technicalOnly: true,
  requiredKeywords: [], excludedKeywords: [], extraTechnicalKeywords: [], retentionDays: 7, undatedLimit: 50,
};
export const KEYWORD_FIELDS = ["requiredKeywords", "excludedKeywords", "extraTechnicalKeywords"] as const;
export type KeywordField = typeof KEYWORD_FIELDS[number];
export const KEYWORD_LIMITS = { count: 50, length: 80 } as const;
export const REQUIRED_YEARS = { min: 0, max: 30 } as const;
/** Suggested experience limit once mid-level is allowed (mid ≈ 3–5 years). */
export const MID_LEVEL_YEARS = 5;
export const RETENTION_DAYS = { min: 1, max: 30 } as const;
export const UNDATED_LIMIT = { min: 0, max: 200 } as const;

export class ProfileInputError extends Error {}
const invalid = (message: string): never => { throw new ProfileInputError(message); };
const ordered = <T extends string>(all: readonly T[], picked: readonly T[]) => all.filter(value => picked.includes(value));
const integerIn = (value: unknown, { min, max }: { min: number; max: number }) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

export function parseProfile(value: unknown): SearchProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid("求职偏好格式无效");
  const p = value as Record<string, unknown>;
  if (Object.keys(p).some(key => !Object.hasOwn(DEFAULT_PROFILE, key))) return invalid("求职偏好含有未知字段");
  const list = (input: unknown, allowed: readonly string[], label: string) => {
    if (!Array.isArray(input) || input.some(item => typeof item !== "string" || !allowed.includes(item))) return invalid(`${label}包含无效选项`);
    return input as string[];
  };
  const countries = ordered(Object.keys(profileCountries) as ProfileCountry[], list(p.countries, Object.keys(profileCountries), "目标国家") as ProfileCountry[]);
  if (!countries.length) return invalid("至少选择一个目标国家");
  const levels = ordered(Object.keys(careerLevels) as CareerLevel[], list(p.careerLevels, Object.keys(careerLevels), "级别") as CareerLevel[]);
  const categories = ordered(ALL_CATEGORIES, list(p.categories, ALL_CATEGORIES, "岗位方向") as JobCategory[]);
  if (!categories.length) return invalid("至少选择一个岗位方向");
  if (p.maxRequiredYears !== null && !integerIn(p.maxRequiredYears, REQUIRED_YEARS)) return invalid(`经验年限上限必须是 ${REQUIRED_YEARS.min}–${REQUIRED_YEARS.max} 的整数，或不限制`);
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
  return { countries, careerLevels: levels, categories, maxRequiredYears: p.maxRequiredYears as number | null, technicalOnly: p.technicalOnly,
    ...keywords, retentionDays: p.retentionDays as number, undatedLimit: p.undatedLimit as number };
}

/**
 * Before the merge, keywords, the experience limit and the technical switches were stored as
 * separate "coarse" settings. A stored profile without those fields takes them from there.
 */
export function legacyProfileFields(coarseJson: string | null | undefined, levels: readonly CareerLevel[]): Partial<SearchProfile> {
  try {
    const c = coarseJson ? JSON.parse(coarseJson) as Partial<CoarseFilter> : {};
    const fields: Partial<SearchProfile> = {};
    for (const field of KEYWORD_FIELDS) if (Array.isArray(c[field])) fields[field] = c[field];
    if (c.maxRequiredYears !== undefined) fields.maxRequiredYears = c.maxRequiredYears !== null && levels.includes("mid") ? Math.max(c.maxRequiredYears, MID_LEVEL_YEARS) : c.maxRequiredYears;
    if (typeof c.rejectNonTechnical === "boolean" || typeof c.requireTechnicalSignals === "boolean") fields.technicalOnly = c.rejectNonTechnical !== false || c.requireTechnicalSignals !== false;
    return fields;
  } catch { return {}; }
}

/** Stored JSON may predate a field or be hand-edited: fill gaps from the defaults (and the legacy coarse settings), fall back entirely if invalid. */
export function readProfile(json: string | null | undefined, legacyCoarseJson?: string | null): SearchProfile {
  try {
    const stored = json ? JSON.parse(json) as Partial<SearchProfile> : {};
    return parseProfile({ ...DEFAULT_PROFILE, ...legacyProfileFields(legacyCoarseJson, stored.careerLevels ?? DEFAULT_PROFILE.careerLevels), ...stored });
  } catch { return DEFAULT_PROFILE; }
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((value, i) => value === b[i]);
/** The part of the profile that changes AI decisions; "" for the default scope (keeps existing caches valid). */
export function profileScope(profile: SearchProfile): string {
  const d = DEFAULT_PROFILE;
  if (same(profile.countries, d.countries) && same(profile.careerLevels, d.careerLevels) && same(profile.categories, d.categories)) return "";
  return JSON.stringify([profile.countries, profile.careerLevels, profile.categories]);
}
export const levelsUnrestricted = (profile: SearchProfile) => profile.careerLevels.length === 0;
export const allCategories = (profile: SearchProfile) => profile.categories.length === ALL_CATEGORIES.length;

const DAY = 86_400_000;
/** Jobs posted at or before this instant are expired. */
export const retentionCutoff = (profile: SearchProfile, now: number) => now - profile.retentionDays * DAY;
export const retentionMs = (profile: SearchProfile) => profile.retentionDays * DAY;

/** Whether the levels limit experience at all (not with any level or senior allowed). */
export const levelsLimitExperience = (levels: readonly CareerLevel[]) => levels.length > 0 && !levels.includes("senior");

/**
 * The first screening round (free, local) derived from the profile:
 * - countries: jobs located clearly outside the chosen countries are dropped;
 * - levels: without senior, Senior/Staff/manager titles and jobs requiring more than
 *   `maxRequiredYears` are dropped; with only early-career levels, an internship / new grad /
 *   junior / 0–2 years cue is required;
 * - `technicalOnly` and the keywords as set.
 * The AI then judges the same preferences (round two).
 */
export function coarseFor(profile: SearchProfile): CoarseFilter {
  const levels = profile.careerLevels, limited = levelsLimitExperience(levels);
  return {
    rejectSeniorTitles: limited,
    rejectForeignLocations: true,
    rejectNonTechnical: profile.technicalOnly,
    requireTechnicalSignals: profile.technicalOnly,
    requireEarlyCareerSignals: limited && levels.every(level => EARLY_CAREER_LEVELS.includes(level)),
    maxRequiredYears: limited ? profile.maxRequiredYears : null,
    requiredKeywords: profile.requiredKeywords,
    excludedKeywords: profile.excludedKeywords,
    extraTechnicalKeywords: profile.extraTechnicalKeywords,
  };
}

/** Whether `next` lets through jobs that `previous` dropped locally for their level. */
export function loosensLevelRules(previous: SearchProfile, next: SearchProfile) {
  const a = coarseFor(previous), b = coarseFor(next);
  const years = (value: number | null) => value ?? Infinity;
  return (a.rejectSeniorTitles && !b.rejectSeniorTitles) || (a.requireEarlyCareerSignals && !b.requireEarlyCareerSignals) || years(b.maxRequiredYears) > years(a.maxRequiredYears);
}
