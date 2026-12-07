import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan, ledger } from "@/modules/crawling/engine/posting-ledger";
import { careerSession, publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { numberedPages } from "@/modules/crawling/engine/list-pages";
import { jd, content, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function baidu(source: SourceRecord): Promise<JobRecord[]> {
  const session = careerSession(), origin = "https://talent.baidu.com";
  await (await session.fetch(`${origin}/jobs/list`)).text();
  const jobs: JobRecord[] = [], selection = createPostingSelection(), seen = new Set<string>();
  for (const recruitType of ["GRADUATE", "INTERN"]) {
    const pages = numberedPages(async page => {
      const body = new URLSearchParams({ recruitType, workPlace: "", pageSize: "10", keyWord: "", postType: "", curPage: String(page), projectType: "" });
      const response = await session.fetch(`${origin}/httservice/getPostListNew`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded;charset=utf-8", referer: `${origin}/jobs/list`, origin, "x-requested-with": "XMLHttpRequest" }, body: body.toString() });
      const data = await response.json() as any;
      if (data.status !== "ok") throw new Error(`百度招聘接口错误：${clean(data.message || data.status)}`);
      return { rows: requireRows(data.data?.list, "百度"), total: Number(data.data?.total ?? Infinity) };
    }, 10, 200);
    for await (const rows of pages) {
      for (const row of rows) {
        if (seen.has(clean(row.postId))) continue; seen.add(clean(row.postId));
        if (!selection.accept(date(row.publishDate), row.postId)) continue;
        const url = `${origin}/jobs/detail/${recruitType}/${encodeURIComponent(row.postId)}`;
        jobs.push({ externalId: clean(row.postId), company: source.name, title: clean(row.name), canonicalUrl: url, applyUrl: url,
          location: clean(row.workPlace), department: clean(row.postType), employmentType: recruitType === "INTERN" ? "实习" : "应届生",
          description: jd(recruitType === "INTERN" ? "招聘类别：实习生" : "招聘类别：校园招聘应届生", content(row.workContent, row.serviceCondition)), postedAt: date(row.publishDate) });
      }
      if (ledger.getStore() && selection.stop(rows.map(row => date(row.publishDate)), true)) return ensureJd(jobs);
    }
  }
  completePostingScan();
  return ensureJd(jobs);
}

export const adapter = defineAdapter({
  id: "baidu",
  crawl: source => baidu(source),
});
