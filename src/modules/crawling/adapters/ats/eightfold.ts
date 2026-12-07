import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson, stripHtml } from "@/modules/crawling/engine/http";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { iso } from "@/modules/crawling/adapters/shared/dates";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function eightfold(source: SourceRecord, account: string): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  const selection = createPostingSelection();
  try {
  for (let start = 0; start < 10000;) {
    const url = new URL("/api/pcsx/search", source.url);
    url.search = new URLSearchParams({ domain: account, start: String(start), num: "50", sort_by: "timestamp" }).toString();
    const data = await fetchJson(url.toString());
    if (!Array.isArray(data.data?.positions)) throw new Error("Eightfold 返回结构已变更");
    const rows = data.data.positions;
    const priorCount = jobs.length;
    const parsed = await mapDetails<any, JobRecord>(rows.filter((j: any) => selection.accept(iso(j.postedTs), j.id)),
      j => [j.id, j.updatedTs, j.postedTs, j.name, j.locations], async j => {
      const detailUrl = new URL("/api/pcsx/position_details", source.url);
      detailUrl.search = new URLSearchParams({ position_id: String(j.id), domain: account }).toString();
      const d = (await fetchJson(detailUrl.toString())).data;
      if (!d?.jobDescription) throw new Error(`Eightfold 职位详情缺失：${j.id}`);
      const url = new URL(d.publicUrl || j.positionUrl, source.url).toString();
      const job = { externalId: clean(j.id || d.atsJobId), company: source.name, title: clean(d.name), canonicalUrl: url, applyUrl: url,
        location: clean(d.locations?.join(" · ") || d.location), department: clean(d.department), workplaceType: clean(d.workLocationOption),
        description: stripHtml(d.jobDescription), postedAt: iso(d.postedTs) };
      jobs.push(job);
      return job;
    }, 1);
    jobs.splice(priorCount, jobs.length - priorCount, ...parsed);
    if (!rows.length || start + rows.length >= Number(data.data.count)) { completePostingScan(); return jobs; }
    if (selection.stop(rows.map((j:any) => iso(j.postedTs)))) return jobs;
    start += rows.length;
  }
  throw new Error("Eightfold 分页超过上限");
  } catch (error) {
    if (!jobs.length) throw error;
    return Object.assign(jobs, { warnings: [`仅完成部分抓取（${jobs.length} 条）：${error instanceof Error ? error.message : error}`] });
  }
}

export const adapter = defineAdapter({
  id: "eightfold",
  crawl: (source, ctx) => eightfold(source, ctx.account),
});
