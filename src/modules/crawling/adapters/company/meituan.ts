import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { jsonPost, names, jd, content, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function meituan(source: SourceRecord): Promise<JobRecord[]> {
  const selection = createPostingSelection(), jobs: JobRecord[] = [];
  for (let page = 1; page <= 200; page++) {
    const data = await fetchJson("https://zhaopin.meituan.com/api/official/job/getJobList", jsonPost({ page: { pageNo: page, pageSize: 50 }, jobShareType: "1", keywords: "", cityList: [], department: [], jfJgList: [], jobType: [], typeCode: [], specialCode: [] }));
    if (data.status !== 1) throw new Error(`美团招聘接口错误：${clean(data.message || data.status)}`);
    const rows = requireRows(data.data?.list, "美团");
    for (const row of rows) if (selection.accept(date(row.firstPostTime), row.jobUnionId)) {
      const url = `https://zhaopin.meituan.com/web/position/detail?jobUnionId=${encodeURIComponent(row.jobUnionId)}`;
      jobs.push({ externalId: clean(row.jobUnionId), company: source.name, title: clean(row.name), canonicalUrl: url, applyUrl: url,
        location: names(row.cityList, "name"), department: clean(row.jobFamily),
        description: jd(row.projectName, row.workYear, content(row.jobDuty, row.jobRequirement)), postedAt: date(row.firstPostTime) });
    }
    if (!rows.length || rows.length < 50) { completePostingScan(); return ensureJd(jobs); }
    if (selection.stop(rows.map(r => date(r.firstPostTime))) || page * 50 >= Number(data.data.total ?? Infinity)) return ensureJd(jobs);
  }
  throw new Error("美团招聘分页超过上限");
}

export const adapter = defineAdapter({
  id: "meituan",
  crawl: source => meituan(source),
});
