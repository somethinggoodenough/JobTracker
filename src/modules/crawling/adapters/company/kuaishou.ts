import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { jd, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function kuaishou(source: SourceRecord): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [], selection = createPostingSelection();
  for (let page = 1; page <= 200; page++) {
  const data = await fetchJson(`https://zhaopin.kuaishou.cn/recruit/e/api/v1/open/positions/simple?pageNum=${page}&pageSize=10&positionNatureCode=C001&recruitProject=socialr`, { headers: { referer: "https://zhaopin.kuaishou.cn/recruit/e/" } });
  if (data.code !== 0 && data.code !== 200) throw new Error(`快手招聘接口错误：${clean(data.message || data.code)}`);
  const rows = requireRows(data.result?.list, "快手");
  jobs.push(...rows.filter(row => selection.accept(date(row.releaseTime), row.id)).map(row => {
    const url = `https://zhaopin.kuaishou.cn/recruit/e/#/official/social/job-info/${row.id}`;
    return { externalId: clean(row.id), company: source.name, title: clean(row.name), canonicalUrl: url, applyUrl: url,
      location: clean(row.workLocationName || row.workLocationCode), department: clean(row.positionCategoryName),
      description: jd(row.description, row.positionDemand), postedAt: date(row.releaseTime) };
  }));
  if (!rows.length || page * 10 >= Number(data.result.total)) { completePostingScan(); return ensureJd(jobs); }
  if (selection.stop(rows.map(r => date(r.releaseTime)))) return ensureJd(jobs);
  }
  throw new Error("快手招聘分页超过上限");
}

export const adapter = defineAdapter({
  id: "kuaishou",
  crawl: source => kuaishou(source),
});
