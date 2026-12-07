import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan, ledger } from "@/modules/crawling/engine/posting-ledger";
import { publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { numberedPages } from "@/modules/crawling/engine/list-pages";
import { names, jd, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function xiaomi(source: SourceRecord): Promise<JobRecord[]> {
  const selection = createPostingSelection(), jobs: JobRecord[] = [];
  const pages = numberedPages(async page => {
    const data = await fetchJson(`https://hr.xiaomi.com/website/api/agent/searchJobPage?keyword=&cityZhNames=&pageSize=100&pageNum=${page}`);
    if (data.code !== 0) throw new Error(`小米招聘接口错误：${clean(data.message || data.code)}`);
    return { rows: requireRows(data.data?.list, "小米"), total: Number(data.data?.total ?? Infinity) };
  }, 100, 150, completePostingScan);
  for await (const rows of pages) {
    for (const row of rows) if (selection.accept(date(row.publishTime), row.jobPostId || row.id)) jobs.push({ externalId: clean(row.jobPostId || row.id), company: source.name,
      title: clean(row.title), canonicalUrl: clean(row.url), applyUrl: clean(row.url), location: names(row.cityZhNames, "name"), department: clean(row.levelOneDeptName),
      description: jd(row.description, row.requirement), postedAt: date(row.publishTime) });
    if (ledger.getStore() && rows.length === 100 && selection.stop(rows.map(row => date(row.publishTime)), true)) break;
  }
  return ensureJd(jobs);
}

export const adapter = defineAdapter({
  id: "xiaomi",
  crawl: source => xiaomi(source),
});
