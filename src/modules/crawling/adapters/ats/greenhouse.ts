import type { CrawlBatch, JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchSource, stripHtml } from "@/modules/crawling/engine/http";
import { hasPublicationDate, selectPostingRows } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { companyFromUrl } from "@/modules/crawling/adapters/shared/board";
import { defineAdapter } from "@/modules/crawling/adapters/types";

function greenhouse(data: any, source: SourceRecord): JobRecord[] {
  const company = clean(data?.name) || source.name || companyFromUrl(source.url);
  return (data?.jobs ?? []).map((job: any) => ({
    externalId: clean(job.id || job.absolute_url), company, title: clean(job.title),
    canonicalUrl: clean(job.absolute_url), applyUrl: clean(job.absolute_url),
    location: clean(job.location?.name) || "未注明",
    workplaceType: /remote|远程/i.test(clean(job.location?.name)) ? "Remote" : null,
    employmentType: clean(job.metadata?.find?.((x: any) => /employment|type/i.test(x?.name))?.value),
    department: clean(job.departments?.map((x: any) => x.name).filter(Boolean).join(" · ")),
    salary: clean(job.pay_input_ranges?.map((x: any) => x.title).filter(Boolean).join(" · ")),
    description: stripHtml(job.content), postedAt: clean(job.first_published) || null,
  }));
}

export async function greenhouseToday(fetchUrl: string, source: SourceRecord): Promise<CrawlBatch> {
  const url = new URL(fetchUrl); url.searchParams.set("content", "false");
  const listing = await (await fetchSource(url.toString())).json() as any;
  if (!Array.isArray(listing.jobs)) throw new Error("Greenhouse 返回结构已变更");
  const unknown = listing.jobs.filter((j:any) => !hasPublicationDate(j.first_published)).length;
  const selected = selectPostingRows<any>(listing.jobs, j => j.first_published, j => j.id);
  completePostingScan();
  if (!selected.length) return [];
  // Large daily batches are cheaper as one feed; small ones fetch only today's JDs.
  const jobs = await mapDetails<any, any>(selected, j => [j.id, j.updated_at, j.first_published], async j => {
      if (j.content) return j;
      const detail = new URL(url); detail.pathname += `/${encodeURIComponent(j.id)}`; detail.search = "";
      return { ...j, ...await (await fetchSource(detail.toString())).json() as any };
    }, 4, selected.length > 20 && !unknown ? async rows => {
      const full = ((await (await fetchSource(fetchUrl)).json()) as any).jobs;
      const byId = new Map(full.map((job: any) => [job.id, job]));
      return rows.map(row => {
        const job = byId.get(row.id);
        if (!job) throw new Error(`Greenhouse 职位在抓取时已变更：${row.id}`);
        return job;
      });
    } : undefined);
  return greenhouse({ jobs }, source);
}

const parts = (url: URL) => url.pathname.split("/").filter(Boolean);

export const adapter = defineAdapter({
  id: "greenhouse",
  resolvesUrl: true,
  match: url => url.hostname.includes("greenhouse.io"),
  fetchUrl: url => {
    if (url.hostname.startsWith("boards-api.")) return null;
    const segments = parts(url);
    const token = segments[0] === "embed" ? url.searchParams.get("for") : segments[0];
    return token ? `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true` : null;
  },
  crawl: (source, ctx) => greenhouseToday(ctx.fetchUrl, source),
});
