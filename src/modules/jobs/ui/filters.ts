import { parseTagFilter } from "@/shared/lib/tech-tags";
import { DEFAULT_VIEW, normalizeView, sameView, viewFromQuery, viewToQuery, type JobView } from "@/modules/jobs/domain/view";

/** Everything the Discover page filters on; mirrored in the URL and sent to /api/jobs. */
export type JobFilters = {
  q: string;
  location: string;
  type: string;
  companyCountry: string;
  /** Scope: countries, levels, categories, experience, work authorization (AI labels). */
  view: JobView;
  tags: string[];
  baseline: boolean;
  hidden: "exclude" | "include" | "only";
  unseen: boolean;
  /** List order; not a filter (kept by "clear all"). */
  sort: "newest" | "match";
  page: number;
};

/** Filters with no search terms, applying `view` (the saved default view on the homepage). */
export const emptyFilters = (view: JobView = DEFAULT_VIEW): JobFilters => ({
  q: "", location: "", type: "", companyCountry: "", view, tags: [],
  baseline: false, hidden: "exclude", unseen: false, sort: "newest", page: 1,
});

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

/** URL query → filters. Without view parameters the default view applies (unknown values fall back). */
export function filtersFromParams(params: Params, defaultView: JobView = DEFAULT_VIEW): JobFilters {
  const page = Number(one(params.page));
  const hidden = one(params.hidden);
  const view = viewFromQuery(name => params[name] === undefined ? null : one(params[name])) ?? defaultView;
  return {
    q: one(params.q).slice(0, 200), location: one(params.location).slice(0, 200), type: one(params.type),
    companyCountry: one(params.companyCountry), view,
    tags: parseTagFilter(one(params.tags)),
    baseline: one(params.baseline) === "1",
    hidden: hidden === "include" || hidden === "only" ? hidden : "exclude",
    unseen: one(params.unseen) === "1",
    sort: one(params.sort) === "match" ? "match" : "newest",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

/** Filters → URL query (defaults omitted so links stay short; the default view too). */
export function filtersToParams(filters: JobFilters, defaultView: JobView = DEFAULT_VIEW): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of ["q", "location", "type", "companyCountry"] as const) if (filters[key]) params.set(key, filters[key]);
  viewToQuery(filters.view, params, defaultView);
  if (filters.tags.length) params.set("tags", filters.tags.join(","));
  if (filters.baseline) params.set("baseline", "1");
  if (filters.hidden !== "exclude") params.set("hidden", filters.hidden);
  if (filters.unseen) params.set("unseen", "1");
  if (filters.sort === "match") params.set("sort", "match");
  if (filters.page > 1) params.set("page", String(filters.page));
  return params;
}

/** Filters → /api/jobs and /api/jobs/tags query. The view is always explicit. */
export function filtersToApi(filters: JobFilters): URLSearchParams {
  const params = new URLSearchParams({ page: String(filters.page), period: "all" });
  for (const key of ["q", "location", "type", "companyCountry"] as const) if (filters[key]) params.set(key, filters[key]);
  viewToQuery(filters.view, params);
  if (filters.tags.length) params.set("tags", filters.tags.join(","));
  if (filters.baseline) params.set("freshness", "published,new,uncertain,baseline");
  if (filters.hidden !== "exclude") params.set("hidden", filters.hidden);
  if (filters.unseen) params.set("seen", "unseen");
  if (filters.sort === "match") params.set("sort", "match");
  return params;
}

/** How many filters differ from "no filters with the default view" (page and sort excluded). */
export function activeFilterCount(filters: JobFilters, defaultView: JobView = DEFAULT_VIEW) {
  const base = emptyFilters(defaultView);
  const { page: _page, sort: _sort, tags, view, ...rest } = filters;
  const a = normalizeView(view), b = normalizeView(defaultView);
  const viewChanges = sameView(a, b) ? 0 : (Object.keys(a) as (keyof JobView)[]).filter(key => JSON.stringify(a[key]) !== JSON.stringify(b[key])).length;
  return tags.length + viewChanges + Object.entries(rest).filter(([key, value]) => value !== base[key as keyof typeof rest]).length;
}
