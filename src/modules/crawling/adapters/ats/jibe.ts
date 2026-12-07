import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson, stripHtml } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { iso } from "@/modules/crawling/adapters/shared/dates";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function jibe(source: SourceRecord): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  const selection = createPostingSelection();
  for (let page = 1; page <= 200; page++) {
    const url = new URL("/api/jobs", source.url); url.searchParams.set("page", String(page)); url.searchParams.set("sortBy", "posted_date"); url.searchParams.set("descending", "true");
    const data = await fetchJson(url.toString());
    if (!Array.isArray(data.jobs)) throw new Error("Jibe 返回结构已变更");
    const rows = data.jobs.map((row: any) => row.data);
    for (const j of rows) if (selection.accept(iso(j.posted_date), j.req_id || j.slug)) jobs.push({
      externalId: clean(j.req_id || j.slug), company: source.name, title: clean(j.title),
      canonicalUrl: j.meta_data?.canonical_url || new URL(`/jobs/${j.slug}`, source.url).toString(),
      applyUrl: j.apply_url, location: clean(j.full_location || j.location_name), employmentType: clean(j.employment_type),
      department: clean(j.department || j.categories?.map((c: any) => c.name).join(" · ")),
      salary: [...(j.tags2 ?? []), ...(j.tags3 ?? [])].join(" - "),
      description: stripHtml([j.description, j.responsibilities, j.qualifications].filter(Boolean).join("\n")), postedAt: iso(j.posted_date) });
    if (!rows.length || page * rows.length >= Number(data.totalCount)) { completePostingScan(); return jobs; }
    if (selection.stop(rows.map((j:any) => iso(j.posted_date)))) return jobs;
  }
  throw new Error("Jibe 分页超过上限");
}

export const adapter = defineAdapter({
  id: "jibe",
  crawl: source => jibe(source),
});
