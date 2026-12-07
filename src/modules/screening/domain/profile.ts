import { careerLevels, jobCategories, type CareerLevel, type JobCategory } from "./classification";
import type { CoarseFilter } from "./defaults";

/**
 * The user's search scope: which countries, levels and role categories to collect,
 * and how long jobs are kept. Stored with the screening settings (same version).
 */
export const profileCountries = { CN: "中国", US: "美国" } as const;
export type ProfileCountry = keyof typeof profileCountries;
export type SearchProfile = {
  countries: ProfileCountry[];
  /** Empty means any level. The AI labels the level either way. */
  careerLevels: CareerLevel[];
  categories: JobCategory[];
  retentionDays: number;
  undatedLimit: number;
};

export const EARLY_CAREER_LEVELS: CareerLevel[] = ["internship", "new_grad", "junior"];
const ALL_CATEGORIES = Object.keys(jobCategories) as JobCategory[];
export const DEFAULT_PROFILE: SearchProfile = {
  countries: ["CN", "US"], careerLevels: EARLY_CAREER_LEVELS, categories: ALL_CATEGORIES, retentionDays: 7, undatedLimit: 50,
};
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
  if (!integerIn(p.retentionDays, RETENTION_DAYS)) return invalid(`保留天数必须是 ${RETENTION_DAYS.min}–${RETENTION_DAYS.max} 的整数`);
  if (!integerIn(p.undatedLimit, UNDATED_LIMIT)) return invalid(`无日期职位上限必须是 ${UNDATED_LIMIT.min}–${UNDATED_LIMIT.max} 的整数`);
  return { countries, careerLevels: levels, categories, retentionDays: p.retentionDays as number, undatedLimit: p.undatedLimit as number };
}

/** Stored JSON may predate a field or be hand-edited: fill gaps from the defaults, fall back entirely if invalid. */
export function readProfile(json: string | null | undefined): SearchProfile {
  try { return json ? parseProfile({ ...DEFAULT_PROFILE, ...JSON.parse(json) }) : DEFAULT_PROFILE; }
  catch { return DEFAULT_PROFILE; }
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

/**
 * Coarse rules as applied for this profile. With any level allowed (or senior), the
 * early-career rules turn off; with mid, the experience threshold widens to 5 years.
 * The stored coarse settings are not changed, so the settings page shows what the user set.
 */
export function effectiveCoarse(coarse: CoarseFilter, profile: SearchProfile): CoarseFilter {
  const levels = profile.careerLevels;
  if (!levels.length || levels.includes("senior"))
    return { ...coarse, rejectSeniorTitles: false, requireEarlyCareerSignals: false, maxRequiredYears: null };
  if (levels.includes("mid"))
    return { ...coarse, requireEarlyCareerSignals: false, maxRequiredYears: coarse.maxRequiredYears === null ? null : Math.max(coarse.maxRequiredYears, 5) };
  return coarse;
}

/** Which coarse switches the profile overrides, for the settings page. */
export function coarseOverrides(coarse: CoarseFilter, profile: SearchProfile): (keyof CoarseFilter)[] {
  const effective = effectiveCoarse(coarse, profile);
  return (Object.keys(coarse) as (keyof CoarseFilter)[]).filter(key => effective[key] !== coarse[key]);
}
