import { careerLevels, jobCategories, type CareerLevel, type JobCategory } from "@/modules/screening/domain/classification";
import { profileCountries, type ProfileCountry } from "@/modules/screening/domain/profile";

/**
 * The scope of jobs shown on the homepage: AI labels to filter on. Every relevant CN/US technical
 * job is stored with its labels, so changing the scope is only a query (no AI request).
 * Empty lists mean "all". The saved default view is applied when the homepage opens.
 */
export type JobView = {
  countries: ProfileCountry[];
  levels: CareerLevel[];
  categories: JobCategory[];
  /** Hide jobs whose JD requires more than this many years; jobs without a stated minimum stay. */
  maxYears: number | null;
  /** Hide jobs that require citizenship, a security clearance or permanent residency. */
  hideRestricted: boolean;
};

export const COUNTRIES = Object.keys(profileCountries) as ProfileCountry[];
export const LEVELS = Object.keys(careerLevels) as CareerLevel[];
export const CATEGORIES = Object.keys(jobCategories) as JobCategory[];
export const ALL_VIEW: JobView = { countries: [], levels: [], categories: [], maxYears: null, hideRestricted: false };
export const DEFAULT_VIEW: JobView = { ...ALL_VIEW, levels: ["internship", "new_grad", "junior"] };
export const MAX_YEARS_OPTIONS = [0, 1, 2, 3, 5, 8] as const;

export class ViewInputError extends Error {}
const ordered = <T extends string>(all: readonly T[], picked: readonly unknown[]) => all.filter(value => picked.includes(value));

/** Normalizes a view: known values only, in a fixed order; selecting every option means "all". */
export function normalizeView(view: JobView): JobView {
  const all = <T extends string>(options: readonly T[], picked: T[]) => picked.length === options.length ? [] : picked;
  return {
    countries: all(COUNTRIES, ordered(COUNTRIES, view.countries)), levels: all(LEVELS, ordered(LEVELS, view.levels)),
    categories: all(CATEGORIES, ordered(CATEGORIES, view.categories)), maxYears: view.maxYears, hideRestricted: view.hideRestricted,
  };
}

/** Validates a saved view (API input). */
export function parseView(value: unknown): JobView {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ViewInputError("默认范围格式无效");
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(key => !Object.hasOwn(ALL_VIEW, key))) throw new ViewInputError("默认范围含有未知字段");
  const list = <T extends string>(input: unknown, options: readonly T[], label: string): T[] => {
    if (!Array.isArray(input) || input.some(item => !options.includes(item))) throw new ViewInputError(`${label}包含无效选项`);
    return input as T[];
  };
  const maxYears = v.maxYears;
  if (maxYears !== null && (typeof maxYears !== "number" || !Number.isInteger(maxYears) || maxYears < 0 || maxYears > 30)) throw new ViewInputError("经验上限必须是 0–30 的整数，或不限");
  if (typeof v.hideRestricted !== "boolean") throw new ViewInputError("身份要求开关必须为布尔值");
  return normalizeView({ countries: list(v.countries, COUNTRIES, "国家"), levels: list(v.levels, LEVELS, "级别"),
    categories: list(v.categories, CATEGORIES, "岗位方向"), maxYears: maxYears as number | null, hideRestricted: v.hideRestricted });
}
export function readView(json: string | null | undefined): JobView {
  try { return json ? parseView(JSON.parse(json)) : DEFAULT_VIEW; } catch { return DEFAULT_VIEW; }
}
export const sameView = (a: JobView, b: JobView) => JSON.stringify(normalizeView(a)) === JSON.stringify(normalizeView(b));

// URL form: countries, levels, categories (comma lists), maxYears, restricted=hide; view=all when
// every field is "all" but that differs from the default. `level`/`category` are older single values.
export const VIEW_PARAMS = ["countries", "levels", "categories", "maxYears", "restricted", "view", "level", "category"] as const;
const split = (value: string | null | undefined) => (value ?? "").split(",").map(item => item.trim()).filter(Boolean);

/** The view in a query string, or null when the query names none (the caller decides: default or all). */
export function viewFromQuery(get: (name: string) => string | null | undefined): JobView | null {
  if (!VIEW_PARAMS.some(name => get(name) != null)) return null;
  const years = Number(get("maxYears"));
  return normalizeView({
    countries: ordered(COUNTRIES, split(get("countries"))),
    levels: ordered(LEVELS, [...split(get("levels")), ...split(get("level"))]),
    categories: ordered(CATEGORIES, [...split(get("categories")), ...split(get("category"))]),
    maxYears: get("maxYears") != null && Number.isInteger(years) && years >= 0 && years <= 30 ? years : null,
    hideRestricted: get("restricted") === "hide",
  });
}
/** Writes the view into `params`; nothing when it equals `fallback` (the default view on the homepage). */
export function viewToQuery(view: JobView, params: URLSearchParams, fallback?: JobView) {
  if (fallback && sameView(view, fallback)) return params;
  const v = normalizeView(view);
  if (v.countries.length) params.set("countries", v.countries.join(","));
  if (v.levels.length) params.set("levels", v.levels.join(","));
  if (v.categories.length) params.set("categories", v.categories.join(","));
  if (v.maxYears !== null) params.set("maxYears", String(v.maxYears));
  if (v.hideRestricted) params.set("restricted", "hide");
  if (!VIEW_PARAMS.some(name => params.has(name))) params.set("view", "all");
  return params;
}

/** SQL conditions on `j.ai_analysis` for a view. Values come from validated enums and integers. */
export function viewConditions(view: JobView): string[] {
  const v = normalizeView(view), list = (values: readonly string[]) => values.map(value => `'${value}'`).join(",");
  const parts: string[] = [];
  if (v.countries.length) parts.push(`EXISTS (SELECT 1 FROM json_each(j.ai_analysis,'$.countries') WHERE value IN (${list(v.countries)}))`);
  if (v.levels.length) parts.push(`json_extract(j.ai_analysis,'$.careerLevel') IN (${list(v.levels)})`);
  if (v.categories.length) parts.push(`EXISTS (SELECT 1 FROM json_each(j.ai_analysis,'$.categories') WHERE value IN (${list(v.categories)}))`);
  if (v.maxYears !== null) parts.push(`(json_extract(j.ai_analysis,'$.minYears') IS NULL OR json_extract(j.ai_analysis,'$.minYears')<=${Math.trunc(v.maxYears)})`);
  if (v.hideRestricted) parts.push(`json_extract(j.ai_analysis,'$.workAuthorization') IS NULL`);
  return parts;
}
