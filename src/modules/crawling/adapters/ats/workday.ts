import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchSource, stripHtml } from "@/modules/crawling/engine/http";
import { currentCrawlWindow, shiftCalendarDate } from "@/modules/crawling/engine/window";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { defineAdapter } from "@/modules/crawling/adapters/types";

function relativePostedAt(value: unknown) {
  const raw = clean(value).toLowerCase();
  if (!raw) return null;
  if (/today|just posted|今天/.test(raw)) return currentCrawlWindow().date;
  if (/yesterday|昨天/.test(raw)) return shiftCalendarDate(currentCrawlWindow().date, -1);
  const match = raw.match(/(\d+)\+?\s*(day|天)/);
  if (match) return shiftCalendarDate(currentCrawlWindow().date, -Number(match[1]));
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

export async function workday(source: SourceRecord): Promise<JobRecord[]> {
  const url = new URL(source.url);
  const tenant = url.hostname.split(".")[0];
  const parts = url.pathname.split("/").filter(Boolean);
  const localeOffset = parts[0]?.match(/^[a-z]{2}-[A-Z]{2}$/) ? 1 : 0;
  const site = parts[localeOffset] || parts[0];
  if (!tenant || !site) throw new Error("无法从 Workday URL 识别 tenant/site");
  const base = `${url.protocol}//${url.host}/wday/cxs/${encodeURIComponent(tenant)}/${encodeURIComponent(site)}`;
  const todayJobs: any[] = [], selection = createPostingSelection();
  const posted = (job: any) => relativePostedAt(job.postedOn);
  let truncated = false;
  for (let offset = 0; offset < 2000; offset += 20) {
    const response = await fetchSource(`${base}/jobs`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ appliedFacets: {}, limit: 20, offset, searchText: "" }) });
    const data = await response.json() as any;
    if (!Array.isArray(data.jobPostings)) throw new Error("Workday 返回结构已变更");
    const rows = data.jobPostings;
    todayJobs.push(...rows.filter((job: any) => selection.accept(posted(job), job.externalPath)));
    if (rows.length < 20 || offset + rows.length >= Number(data.total ?? Infinity)) { completePostingScan(); break; }
    if (selection.stop(rows.map(posted))) break;
    if (offset === 1980) truncated = true;
  }
  const results = await mapDetails<any, JobRecord>(todayJobs, job => [job.externalPath, job.updatedAt, job.title, job.locationsText, relativePostedAt(job.postedOn)], async job => {
        const detailResponse = await fetchSource(`${base}${job.externalPath}`);
        const detail = (await detailResponse.json() as any).jobPostingInfo ?? {};
        if (!detail.jobDescription || !detail.title) throw new Error(`Workday 职位详情缺失：${job.externalPath}`);
        const canonical = detail.externalUrl || `${url.protocol}//${url.host}${url.pathname.replace(/\/$/, "")}${job.externalPath}`;
        return {
          externalId: clean(job.externalPath || detail.jobReqId || detail.jobPostingId), company: source.name,
          title: clean(detail.title || job.title), canonicalUrl: canonical, applyUrl: canonical,
          location: clean(detail.location || job.locationsText) || "未注明", workplaceType: clean(detail.remoteType),
          employmentType: clean(detail.timeType), department: clean(detail.jobFamily), salary: clean(detail.compensation),
          description: stripHtml(detail.jobDescription), postedAt: clean(detail.startDate) || relativePostedAt(job.postedOn),
        } satisfies JobRecord;
  });
  return truncated ? Object.assign(results, { warnings: ["Workday 今日职位超过 2000 条，本次仅完成部分分页"] }) : results;
}

export const adapter = defineAdapter({
  id: "workday",
  resolvesUrl: true,
  match: url => url.hostname.includes("myworkdayjobs.com"),
  crawl: source => workday(source),
});
