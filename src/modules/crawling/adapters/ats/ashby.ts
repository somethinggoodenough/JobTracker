import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, stripHtml, fetchSource } from "@/modules/crawling/engine/http";
import { selectPostingRows } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { companyFromUrl } from "@/modules/crawling/adapters/shared/board";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export function ashby(data: any, source: SourceRecord): JobRecord[] {
  const rows = data?.jobs ?? [];
  const selected = selectPostingRows<any>(rows, j => j.publishedAt, job => job.id || job.jobUrl);
  completePostingScan();
  return selected.map((job: any) => ({
    externalId: clean(job.id || job.jobUrl), company: source.name || companyFromUrl(source.url),
    title: clean(job.title), canonicalUrl: clean(job.jobUrl || job.applyUrl),
    applyUrl: clean(job.applyUrl || job.jobUrl),
    location: clean(job.location || job.secondaryLocations?.map((x: any) => x.location).join(" · ")) || "未注明",
    workplaceType: clean(job.workplaceType) || (job.isRemote ? "Remote" : ""),
    employmentType: clean(job.employmentType), department: clean(job.department || job.team),
    salary: clean(job.compensationTierSummary), description: stripHtml(job.descriptionPlain || job.descriptionHtml),
    postedAt: clean(job.publishedAt) || null,
  }));
}

const parts = (url: URL) => url.pathname.split("/").filter(Boolean);

export const adapter = defineAdapter({
  id: "ashby",
  resolvesUrl: true,
  match: url => url.hostname.includes("ashbyhq.com"),
  fetchUrl: url => !url.hostname.startsWith("api.") && parts(url)[0]
    ? `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(parts(url)[0])}` : null,
  crawl: async (source, ctx) => {
    const data = await (await fetchSource(ctx.fetchUrl)).json();
    if (!Array.isArray((data as any)?.jobs)) throw new Error("Ashby 返回结构已变更");
    return ashby(data, source);
  },
});
