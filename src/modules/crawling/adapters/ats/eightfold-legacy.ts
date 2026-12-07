import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { clean, fetchJson, fetchSource } from "@/modules/crawling/engine/http";
import { jobPostingJson, publicDate, requireRows } from "@/modules/crawling/engine/career-session";
import { createPostingSelection, isCrawlCandidate } from "@/modules/crawling/engine/policy";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { record, jd } from "@/modules/crawling/adapters/shared/career-page";
import { defineAdapter } from "@/modules/crawling/adapters/types";

// Netflix's legacy public search remains available while its PCSX endpoint is restricted.
export async function eightfoldLegacy(source: SourceRecord, account: string): Promise<JobRecord[]> {
  const select = createPostingSelection(), jobs: JobRecord[] = [];
  for (let start = 0; start < 1000;) {
    const url = new URL("/api/apply/v2/jobs", source.url);
    url.search = new URLSearchParams({ domain: account, start: String(start), sort_by: "new" }).toString();
    const data = await fetchJson(url.href), rows = requireRows(data.positions, "Eightfold legacy");
    const selected = rows.filter(j => select.accept(null, j.id));
    jobs.push(...(await mapDetails<any, JobRecord>(selected, row => [row.id, row.updatedTs, row.name, row.locations], async row => {
      const url = new URL(`/careers/job/${row.id}`, source.url).href;
      const d = jobPostingJson(await (await fetchSource(url)).text());
      const date = publicDate(d.datePosted);
      const locations = [d.jobLocation].flat().filter(Boolean).map((l: any) => [l.address?.addressLocality, l.address?.addressRegion, l.address?.addressCountry].filter(Boolean).join(", ")).join(" · ");
      return { ...record(source, row.id, d.title || row.name, url, jd(d.description), locations || (row.locations ?? []).join(" · "), date), employmentType: clean([d.employmentType].flat().join(" · ")) };
    })).filter(job => isCrawlCandidate(job.postedAt)));
    start += rows.length;
    if (!rows.length || start >= Number(data.count)) { completePostingScan(); return jobs; }
    if (select.stop(rows.map(() => null))) return jobs;
  }
  throw new Error("Eightfold legacy 分页超过上限");
}

export const adapter = defineAdapter({
  id: "eightfold_legacy",
  crawl: (source, ctx) => eightfoldLegacy(source, ctx.account),
});
