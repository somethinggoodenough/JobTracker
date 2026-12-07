import { AI_POLICY, careerLevels, jobCategories } from "@/modules/screening/domain/classification";
import { companyCountries } from "@/modules/catalog";
import { dayWindow } from "@/modules/crawling";
import { parseTagFilter } from "@/shared/lib/tech-tags";
import { DEFAULT_PROFILE, allCategories, profileScope, retentionCutoff, type SearchProfile } from "@/modules/screening/domain/profile";

export const JOBS_PAGE_SIZE = 50;
export const DEFAULT_FRESHNESS = "published,new,uncertain";
const freshnessLevels = new Set(["published", "new", "uncertain", "baseline"]);
export function todayJobCondition(start: string, end: string) {
  return `((j.publication_verified=1 AND j.posted_at>=${start} AND j.posted_at<${end}) OR
    (j.freshness='new' AND j.first_seen_at>=${start} AND j.first_seen_at<${end}))`;
}
const companyNames = {
  CN: JSON.stringify(companyCountries.CN.map(name => name.toLowerCase())),
  US: JSON.stringify(companyCountries.US.map(name => name.toLowerCase())),
};
const classifiedNames = JSON.stringify([...new Set([...companyCountries.CN, ...companyCountries.US].map(name => name.toLowerCase()))]);

/**
 * Jobs outside the current search profile stay stored (a wider profile shows them again)
 * but are not listed. Values come from validated enums, so they are inlined.
 */
export function profileScopeCondition(profile: SearchProfile) {
  const list = (values: readonly string[]) => values.map(value => `'${value}'`).join(",");
  if (!profileScope(profile)) return "1=1";
  const parts: string[] = [];
  if (profile.countries.length < 2) parts.push(`EXISTS (SELECT 1 FROM json_each(j.ai_analysis,'$.countries') WHERE value IN (${list(profile.countries)}))`);
  if (profile.careerLevels.length) parts.push(`json_extract(j.ai_analysis,'$.careerLevel') IN (${list(profile.careerLevels)})`);
  if (!allCategories(profile)) parts.push(`EXISTS (SELECT 1 FROM json_each(j.ai_analysis,'$.categories') WHERE value IN (${list(profile.categories)}))`);
  return parts.length ? parts.join(" AND ") : "1=1";
}

export function jobQuery(url: URL, now = new Date(), profile: SearchProfile = DEFAULT_PROFILE) {
  const raw = url.searchParams.get("page") ?? "1";
  const page = /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Math.max(1, Number(raw)) : 1;
  const scope = profileScopeCondition(profile);
  const conditions = ["j.posted_at > ?1", `j.ai_policy='${AI_POLICY}' AND json_extract(j.ai_analysis,'$.accepted')=1`, scope];
  const bindings: (string | number)[] = [new Date(retentionCutoff(profile, now.getTime())).toISOString()];
  const today = dayWindow(now);
  const freshness = [...new Set((url.searchParams.get("freshness") ?? DEFAULT_FRESHNESS).split(",").map(key => key.trim()))];
  if (freshness.length < 1 || freshness.some(key => !freshnessLevels.has(key))) conditions.push("0=1");
  else if (freshness.length < freshnessLevels.size) {
    const start = bindings.length;
    bindings.push(...freshness);
    conditions.push(`CASE WHEN j.publication_verified=1 THEN 'published' ELSE j.freshness END
      IN (${freshness.map((_, i) => `?${start+i+1}`).join(",")})`);
  }
  if (url.searchParams.get("period") === "today") {
    bindings.push(today.start, today.end);
    conditions.push(todayJobCondition(`?${bindings.length - 1}`, `?${bindings.length}`));
  }
  for (const [parameter, columns] of [["q", ["title", "company", "description"]], ["location", ["location"]], ["type", ["workplace_type", "employment_type"]]] as const) {
    let value = (url.searchParams.get(parameter) ?? "").trim().slice(0, 200);
    if (parameter === "type") value = value.toLowerCase().replace(/[-_\s]+/g, "");
    if (!value) continue;
    bindings.push(value);
    conditions.push(`(${columns.map(column => {
      const field = parameter === "type" ? `replace(replace(replace(lower(j.${column}),'-',''),'_',''),' ','')` : `j.${column}`;
      return `instr(lower(${field}),lower(?${bindings.length})) > 0`;
    }).join(" OR ")})`);
  }
  const category = url.searchParams.get("category"), level = url.searchParams.get("level");
  if (category) {
    bindings.push(category);
    conditions.push(Object.hasOwn(jobCategories, category) ? `EXISTS (SELECT 1 FROM json_each(j.ai_analysis,'$.categories') WHERE value=?${bindings.length})` : `(?${bindings.length} IS NULL AND 0=1)`);
  }
  if (level) {
    bindings.push(level);
    conditions.push(Object.hasOwn(careerLevels, level) ? `json_extract(j.ai_analysis,'$.careerLevel')=?${bindings.length}` : `(?${bindings.length} IS NULL AND 0=1)`);
  }
  const companyCountry = url.searchParams.get("companyCountry")?.trim().toUpperCase();
  if (companyCountry === "CN" || companyCountry === "US") {
    const selected = `?${bindings.push(companyNames[companyCountry])}`;
    const known = `?${bindings.push(classifiedNames)}`;
    // An identified employer takes precedence over the board's own company name.
    conditions.push(`(lower(trim(j.company)) IN (SELECT value FROM json_each(${selected})) OR (
      lower(trim(j.company)) NOT IN (SELECT value FROM json_each(${known})) AND j.source_id IN (
        SELECT id FROM sources WHERE lower(trim(name)) IN (SELECT value FROM json_each(${selected}))
      )
    ))`);
  } else if (companyCountry) {
    conditions.push("0=1");
  }
  // Seen / hidden marks (job_marks). Hidden jobs are excluded unless asked for.
  const hidden = url.searchParams.get("hidden");
  const hiddenMark = "EXISTS (SELECT 1 FROM job_marks m WHERE m.job_key=j.dedupe_key AND m.hidden_at IS NOT NULL)";
  if (hidden === "only") conditions.push(hiddenMark);
  else if (hidden !== "include") conditions.push(`NOT ${hiddenMark}`);
  if (url.searchParams.get("seen") === "unseen") conditions.push("NOT EXISTS (SELECT 1 FROM job_marks m WHERE m.job_key=j.dedupe_key AND m.seen_at IS NOT NULL)");
  // Technology tags (job_tags): every selected tag must be present.
  for (const key of parseTagFilter(url.searchParams.get("tags"))) {
    bindings.push(key);
    conditions.push(`EXISTS (SELECT 1 FROM job_tags jt WHERE jt.job_id=j.id AND jt.tag_key=?${bindings.length})`);
  }
  return { page, pageSize: JOBS_PAGE_SIZE, where: conditions.join(" AND "), bindings, today, includesBaseline: freshness.includes("baseline"), scope };
}
export function pagination(total: number, requestedPage: number) {
  const totalPages = Math.max(1, Math.ceil(total / JOBS_PAGE_SIZE)), page = Math.min(requestedPage, totalPages);
  return { page, pageSize: JOBS_PAGE_SIZE, total, totalPages, offset: (page - 1) * JOBS_PAGE_SIZE };
}
