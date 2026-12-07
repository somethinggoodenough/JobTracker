import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan, ID_SCAN_PAGES, ledger } from "@/modules/crawling/engine/posting-ledger";
import { publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { jsonPost, names, jd, content, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function netease(source: SourceRecord): Promise<JobRecord[]> {
  const tracked = !!ledger.getStore(), selection = createPostingSelection(), jobs: JobRecord[] = [];
  for (let currentPage = 1; currentPage <= (tracked ? ID_SCAN_PAGES : 1); currentPage++) {
    const data = await fetchJson("https://hr.163.com/api/hr163/position/queryPage", jsonPost({ currentPage, pageSize: 50 }));
    if (data.code !== 200 && data.code !== 0) throw new Error(`网易招聘接口错误：${clean(data.message || data.code)}`);
    const rows = requireRows(data.data?.list, "网易");
    for (const row of rows) {
      const published = date(row.publishTime), updated = date(row.updateTime);
      if (!selection.accept(published || updated, row.id, published ? "published" : "updated")) continue;
      const url = `https://hr.163.com/job-detail.html?id=${encodeURIComponent(row.id)}`;
      jobs.push({ externalId: clean(row.id), company: source.name, title: clean(row.name), canonicalUrl: url, applyUrl: url,
        location: names(row.workPlaceNameList, "name"), department: clean(row.firstDepName), employmentType: clean(row.reqWorkYearsName),
        description: jd(row.reqWorkYearsName, content(row.description, row.requirement)), postedAt: published || updated, dateKind: published ? "published" : "updated" });
    }
    if (rows.length < 50 || currentPage * 50 >= Number(data.data?.total ?? Infinity)) { completePostingScan(); break; }
    if (selection.stop(rows.map(row => date(row.publishTime)))) break;
  }
  return ensureJd(jobs);
}

export const adapter = defineAdapter({
  id: "netease",
  crawl: source => netease(source),
});
