import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, stripHtml, fetchSource } from "@/modules/crawling/engine/http";
import { selectPostingRows } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { companyFromUrl } from "@/modules/crawling/adapters/shared/board";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export function lever(data: any, source: SourceRecord): JobRecord[] {
  const rows = Array.isArray(data) ? data : [];
  const date = (j:any) => j.createdAt && Number.isFinite(new Date(j.createdAt).getTime()) ? new Date(j.createdAt).toISOString() : null;
  const selected = selectPostingRows<any>(rows, date, job => job.id || job.hostedUrl);
  completePostingScan();
  return selected.map((job: any) => ({
    externalId: clean(job.id || job.hostedUrl), company: source.name || companyFromUrl(source.url),
    title: clean(job.text), canonicalUrl: clean(job.hostedUrl || job.applyUrl),
    applyUrl: clean(job.applyUrl || job.hostedUrl), location: clean(job.categories?.location) || "未注明",
    workplaceType: clean(job.workplaceType), employmentType: clean(job.categories?.commitment),
    department: clean(job.categories?.department || job.categories?.team),
    salary: job.salaryRange ? clean(`${job.salaryRange.currency ?? ""} ${job.salaryRange.min ?? ""}-${job.salaryRange.max ?? ""}`) : "",
    description: stripHtml(job.descriptionPlain || `${job.description ?? ""}\n${job.additional ?? ""}`),
    postedAt: date(job),
  }));
}

const parts = (url: URL) => url.pathname.split("/").filter(Boolean);

export const adapter = defineAdapter({
  id: "lever",
  resolvesUrl: true,
  match: url => url.hostname.includes("lever.co"),
  fetchUrl: url => !url.hostname.startsWith("api.") && parts(url)[0]
    ? `https://api.lever.co/v0/postings/${encodeURIComponent(parts(url)[0])}?mode=json` : null,
  crawl: async (source, ctx) => {
    const data = await (await fetchSource(ctx.fetchUrl)).json();
    if (!Array.isArray(data)) throw new Error("Lever 返回结构已变更");
    return lever(data, source);
  },
});
