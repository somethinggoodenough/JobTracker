import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan, ledger } from "@/modules/crawling/engine/posting-ledger";
import { publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { jsonPost, jd, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function xiaohongshu(source: SourceRecord): Promise<JobRecord[]> {
  const selection = createPostingSelection(), jobs: JobRecord[] = [];
  for (let page = 1; page <= 200; page++) {
    const data = await fetchJson("https://job.xiaohongshu.com/websiterecruit/position/pageQueryPosition", jsonPost({ positionName: "", pageNum: page, pageSize: 50, recruitType: "social" }));
    if (data.success !== true || data.statusCode !== 200) throw new Error(`小红书招聘接口错误：${clean(data.errorMsg || data.statusCode)}`);
    const rows = requireRows(data.data?.list, "小红书");
    for (const row of rows) if (selection.accept(date(row.publishTime), row.positionId || row.id)) {
      const url = `https://job.xiaohongshu.com/social/position/${row.positionId}`;
      jobs.push({ externalId: clean(row.positionId), company: source.name, title: clean(row.positionName), canonicalUrl: url, applyUrl: url,
        location: clean(row.workplace), department: clean(row.jobType), description: jd(row.jobProjectName, row.duty, row.qualification), postedAt: date(row.publishTime) });
    }
    if (!rows.length || page * 50 >= Number(data.data.total) || rows.length < 50) { completePostingScan(); return ensureJd(jobs); }
    if (ledger.getStore() && selection.stop(rows.map(row => date(row.publishTime)), true)) return ensureJd(jobs);
  }
  throw new Error("小红书招聘分页超过上限");
}

export const adapter = defineAdapter({
  id: "xiaohongshu",
  crawl: source => xiaohongshu(source),
});
