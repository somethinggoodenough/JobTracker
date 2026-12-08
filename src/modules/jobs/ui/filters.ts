import { parseTagFilter } from "@/shared/lib/tech-tags";

/** Everything the Discover page filters on; mirrored in the URL and sent to /api/jobs. */
export type JobFilters = {
  q: string;
  location: string;
  type: string;
  companyCountry: string;
  category: string;
  level: string;
  tags: string[];
  baseline: boolean;
  hidden: "exclude" | "include" | "only";
  unseen: boolean;
  /** List order; not a filter (kept by "clear all"). */
  sort: "newest" | "match";
  page: number;
};

export const defaultFilters: JobFilters = {
  q: "", location: "", type: "", companyCountry: "", category: "", level: "", tags: [],
  baseline: false, hidden: "exclude", unseen: false, sort: "newest", page: 1,
};

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

/** URL query → filters (unknown values fall back to defaults). */
export function filtersFromParams(params: Params): JobFilters {
  const page = Number(one(params.page));
  const hidden = one(params.hidden);
  return {
    q: one(params.q).slice(0, 200), location: one(params.location).slice(0, 200), type: one(params.type),
    companyCountry: one(params.companyCountry), category: one(params.category), level: one(params.level),
    tags: parseTagFilter(one(params.tags)),
    baseline: one(params.baseline) === "1",
    hidden: hidden === "include" || hidden === "only" ? hidden : "exclude",
    unseen: one(params.unseen) === "1",
    sort: one(params.sort) === "match" ? "match" : "newest",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

/** Filters → URL query (defaults omitted so links stay short). */
export function filtersToParams(filters: JobFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of ["q", "location", "type", "companyCountry", "category", "level"] as const) if (filters[key]) params.set(key, filters[key]);
  if (filters.tags.length) params.set("tags", filters.tags.join(","));
  if (filters.baseline) params.set("baseline", "1");
  if (filters.hidden !== "exclude") params.set("hidden", filters.hidden);
  if (filters.unseen) params.set("unseen", "1");
  if (filters.sort === "match") params.set("sort", "match");
  if (filters.page > 1) params.set("page", String(filters.page));
  return params;
}

/** Filters → /api/jobs and /api/jobs/tags query. */
export function filtersToApi(filters: JobFilters): URLSearchParams {
  const params = new URLSearchParams({ page: String(filters.page), period: "all" });
  for (const key of ["q", "location", "type", "companyCountry", "category", "level"] as const) if (filters[key]) params.set(key, filters[key]);
  if (filters.tags.length) params.set("tags", filters.tags.join(","));
  if (filters.baseline) params.set("freshness", "published,new,uncertain,baseline");
  if (filters.hidden !== "exclude") params.set("hidden", filters.hidden);
  if (filters.unseen) params.set("seen", "unseen");
  if (filters.sort === "match") params.set("sort", "match");
  return params;
}

/** How many filters differ from the defaults (page and sort excluded). */
export function activeFilterCount(filters: JobFilters) {
  const { page: _page, sort: _sort, tags, ...rest } = filters;
  return tags.length + Object.entries(rest).filter(([key, value]) => value !== defaultFilters[key as keyof typeof rest]).length;
}
