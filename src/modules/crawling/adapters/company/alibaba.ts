import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { careerSession, publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { jsonPost, names, jd, content, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function alibaba(source: SourceRecord, account: string): Promise<JobRecord[]> {
  const session = careerSession(), origin = new URL(source.url).origin;
  const html = await (await session.fetch(source.url)).text();
  const token = html.match(/name=["']_csrf["'][^>]*content=["']([^"']+)/)?.[1] || session.cookie(origin, "XSRF-TOKEN");
  if (!token) throw new Error("阿里招聘匿名 CSRF 初始化失败");
  const headers = { "content-type": "application/json", origin, referer: source.url };
  const request = async (path: string, body: unknown) => {
    const data = await (await session.fetch(`${origin}${path}?_csrf=${encodeURIComponent(token)}`, { ...jsonPost(body), headers })).json() as any;
    if (data.success !== true) throw new Error(`阿里招聘接口错误：${clean(data.errorMsg || data.errorCode)}`);
    return data;
  };
  const campus = account === "campus", selection = createPostingSelection(), jobs: JobRecord[] = [];
  // Discover current recruitment batches instead of hardcoding the graduation year.
  let batches: any[] = [{ id: "" }];
  if (campus) {
    const result = await request("/searchCondition/listBatch", { channel: "campus_group_official_site", language: "zh" });
    batches = [...requireRows(result.content?.graduate, "阿里校招批次"), ...(result.content.internship ?? [])];
    if (!batches.length) throw new Error("阿里暂无公开校招批次");
  }
  const seen = new Set<string>();
  for (const batch of batches) for (let page = 1; page <= 150; page++) {
    const result = await request("/position/search", { pageIndex: page, pageSize: 50, batchId: batch.id, channel: campus ? "campus_group_official_site" : "group_official_site", language: "zh", categories: "", deptCodes: [], key: "", regions: "", subCategories: "" });
    const rows = result.content?.datas === null && result.content?.totalCount === 0 ? [] : requireRows(result.content?.datas, "阿里招聘");
    for (const row of rows) {
      if (seen.has(clean(row.id))) continue; seen.add(clean(row.id));
      if (!selection.accept(date(row.publishTime), row.id)) continue;
      const path = campus ? "/campus/position-detail" : "/off-campus/position-detail";
      const url = `${origin}${path}?positionId=${row.id}${campus ? `&batchId=${batch.id}` : ""}`;
      jobs.push({ externalId: clean(row.id), company: source.name, title: clean(row.name), canonicalUrl: url, applyUrl: url,
        location: names(row.workLocations, "name"), department: clean(row.categoryName), employmentType: clean(row.categoryType),
        description: jd(row.batchName || batch.name, content(row.description, row.requirement)), postedAt: date(row.publishTime) });
    }
    if (!rows.length || page * 50 >= Number(result.content.totalCount) || selection.stop(rows.map(r => date(r.publishTime)))) break;
    if (page === 150) throw new Error("阿里招聘分页超过上限");
  }
  return ensureJd(jobs);
}

export const adapter = defineAdapter({
  id: "alibaba",
  crawl: (source, ctx) => alibaba(source, ctx.account),
});
