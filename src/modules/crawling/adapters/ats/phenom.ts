import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { clean, fetchJson, fetchSource } from "@/modules/crawling/engine/http";
import { jobPostingJson, publicDate, requireRows } from "@/modules/crawling/engine/career-session";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { record, jd } from "@/modules/crawling/adapters/shared/career-page";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function phenom(source: SourceRecord): Promise<JobRecord[]> {
  const select = createPostingSelection(), jobs: JobRecord[] = [];
  for (let from = 0; from < 20000;) {
    const payload = await fetchJson(new URL("/widgets", source.url).href, {
      method: "POST", headers: { "content-type": "application/json", referer: source.url },
      body: JSON.stringify({ lang: "en_global", deviceType: "desktop", country: "global", ddoKey: "refineSearch", from,
        jobs: true, counts: true, all_fields: ["category", "country", "state", "city", "type"], pageName: "search-results", size: 500,
        keywords: "", global: true, selected_fields: {}, locationData: {}, sortBy: "" }),
    });
    const data = payload.refineSearch;
    if (data?.status !== 200) throw new Error("Cisco Phenom 公开职位接口返回错误");
    const rows = requireRows(data.data?.jobs, "Phenom"), date = (j: any) => publicDate(j.postedDate);
    jobs.push(...await mapDetails<any, JobRecord>(rows.filter(j => select.accept(date(j), j.jobId || j.reqId)),
      j => [j.jobId || j.reqId, j.updatedDate, j.postedDate, j.title, j.multi_location], async j => {
      const url = new URL(`/global/en/job/${j.jobId || j.reqId}`, source.url).href;
      const html = await (await fetchSource(url)).text();
      const d = jobPostingJson(html);
      return { ...record(source, j.jobId || j.reqId, d.title || j.title, url, jd(d.description),
        (j.multi_location ?? []).join(" · ") || clean(j.location) || "未注明", publicDate(d.datePosted) || date(j)),
        applyUrl: clean(j.applyUrl) || url, employmentType: clean(j.type), department: clean(j.department || j.category), workplaceType: clean(j.RemoteType) };
    }));
    from += rows.length;
    // Phenom search is relevance ordered, so never stop at a page of old dates.
    if (!rows.length || from >= Number(data.totalHits)) { completePostingScan(); return jobs; }
    if ((select.stop(rows.map(date)) && rows.every(j => !date(j)))) return jobs;
  }
  throw new Error("Cisco Phenom 分页超过上限");
}

export const adapter = defineAdapter({
  id: "phenom",
  crawl: source => phenom(source),
});
