import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { requireRows } from "@/modules/crawling/engine/career-session";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { chinaDate, record, jd } from "@/modules/crawling/adapters/shared/career-page";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function kuaishouCampus(source: SourceRecord, account: string): Promise<JobRecord[]> {
  if (!account) throw new Error("快手校园招聘需要配置当前招聘项目编号");
  const select = createPostingSelection(), jobs: JobRecord[] = [];
  for (let page = 1; page <= 200; page++) {
    const data = await fetchJson("https://campus.kuaishou.cn/recruit/campus/e/api/v1/open/positions/simple", {
      method: "POST", headers: { "content-type": "application/json", origin: "https://campus.kuaishou.cn", referer: source.url },
      body: JSON.stringify({ pageNum: page, pageSize: 50, recruitSubProjectCodes: account.split(",") }),
    });
    if (data.code !== 0) throw new Error(`快手校园接口错误：${clean(data.message || data.code)}`);
    const rows = requireRows(data.result?.list, "快手校园"), date = (j: any) => chinaDate(j.releaseTime);
    for (const j of rows) if (select.accept(date(j), j.id)) jobs.push({
      ...record(source, j.id, j.name, `${new URL(source.url).origin}/recruit/campus/e/#/campus/job-info/${j.id}`,
        jd(j.description, j.positionDemand), (j.workLocationDicts ?? []).map((l: any) => l.name).join(" · ") || "中国", date(j)), employmentType: clean(j.positionNatureCode),
    });
    if (!rows.length || page >= Number(data.result.pages) || data.result.hasNextPage === false) { completePostingScan(); return jobs; }
    if ((select.stop(rows.map(date)) && rows.every(j => !date(j)))) return jobs;
  }
  throw new Error("快手校园分页超过上限");
}

export const adapter = defineAdapter({
  id: "kuaishou_campus",
  match: url => url.hostname === "campus.kuaishou.cn",
  crawl: (source, ctx) => kuaishouCampus(source, ctx.account),
});
