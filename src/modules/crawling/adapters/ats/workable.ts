import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchSource, stripHtml } from "@/modules/crawling/engine/http";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function workable(source: SourceRecord): Promise<JobRecord[]> {
  const url = new URL(source.url);
  const parts = url.pathname.split("/").filter(Boolean);
  const account = parts[0] === "api" ? parts[3] : parts[0];
  if (!account) throw new Error("无法从 Workable URL 识别 account");
  const endpoint = `https://apply.workable.com/api/v3/accounts/${encodeURIComponent(account)}/jobs`;
  const selected: any[] = [], selection = createPostingSelection(); let token: string | undefined;
  for (let page = 0; page < 100; page++) {
    const response = await fetchSource(endpoint, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "", location: [], department: [], worktype: [], remote: [], ...(token ? { token } : {}) }) });
    const data = await response.json() as any, rows = data.results ?? data.jobs;
    if (!Array.isArray(rows)) throw new Error("Workable 接口缺少职位列表，不能视为没有新职位");
    const published = (job: any) => clean(job.published || job.published_at) || null;
    selected.push(...rows.filter((job: any) => selection.accept(published(job), job.shortcode)));
    if (!data.nextPage || !rows.length) { completePostingScan(); break; }
    if (selection.stop(rows.map(published))) break;
    if (data.nextPage === token) throw new Error("Workable 返回重复分页标记");
    token = data.nextPage;
    if (page === 99) throw new Error("Workable 分页超过上限");
  }
  return mapDetails<any, JobRecord>(selected, job => [job.shortcode, job.updated_at, job.published, job.title], async (job) => {
    const response = await fetchSource(`https://apply.workable.com/api/v2/accounts/${encodeURIComponent(account)}/jobs/${encodeURIComponent(job.shortcode)}`);
    const detail = await response.json() as any;
    if (!detail.description) throw new Error(`Workable 职位完整 JD 缺失：${job.shortcode}`);
    return {
    externalId: clean(job.shortcode || job.id || job.url), company: source.name, title: clean(job.title),
    canonicalUrl: clean(job.url || `https://apply.workable.com/${account}/j/${job.shortcode}/`),
    applyUrl: clean(job.url || `https://apply.workable.com/${account}/j/${job.shortcode}/`),
    location: (Array.isArray(job.locations) ? job.locations : [job.location]).map((location: any) => typeof location === "string" ? location : [location?.city, location?.region, location?.country].filter(Boolean).join(", ")).filter(Boolean).join(" · ") || "未注明",
    workplaceType: job.remote ? "Remote" : clean(job.workplace), employmentType: clean(job.employment_type || job.type),
    department: Array.isArray(job.department) ? job.department.join(" · ") : clean(job.department), salary: clean(job.salary), description: stripHtml([detail.description, detail.requirements, detail.benefits].filter(Boolean).join("\n\n")),
    postedAt: clean(job.published || job.published_at) || null,
  }; });
}

export const adapter = defineAdapter({
  id: "workable",
  resolvesUrl: true,
  match: url => url.hostname.includes("workable.com"),
  crawl: source => workable(source),
});
