import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan, ledger } from "@/modules/crawling/engine/posting-ledger";
import { publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { numberedPages } from "@/modules/crawling/engine/list-pages";
import { jsonPost, names, jd, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function antgroup(source: SourceRecord): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [], selection = createPostingSelection();
  const pages = numberedPages(async page => {
    const data = await fetchJson("https://hrcareersweb.antgroup.com/api/social/position/search", jsonPost({ key: "", regions: "", categories: "", subCategories: "", bgCode: "", socialQrCode: "", pageIndex: page, pageSize: 20, channel: "group_official_site", language: "zh" }));
    if (data.success !== true) throw new Error(`蚂蚁招聘接口错误：${clean(data.errorMsg || data.errorCode)}`);
    return { rows: requireRows(data.content, "蚂蚁集团"), total: Number(data.totalCount ?? Infinity) };
  }, 20, 500, completePostingScan);
  for await (const rows of pages) {
    for (const row of rows) if (selection.accept(date(row.publishTime), row.positionId || row.id)) {
      const url = `https://talent.antgroup.com/off-campus-position/${row.id}`;
      jobs.push({ externalId: clean(row.id), company: source.name, title: clean(row.name), canonicalUrl: url, applyUrl: url,
        location: names(row.workLocations, "name"), department: clean(row.department), description: jd(row.description, row.requirement), postedAt: date(row.publishTime) });
    }
    if (ledger.getStore() && rows.length === 20 && selection.stop(rows.map(row => date(row.publishTime)), true)) break;
  }
  return ensureJd(jobs);
}

export const adapter = defineAdapter({
  id: "antgroup",
  crawl: source => antgroup(source),
});
