import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson, stripHtml } from "@/modules/crawling/engine/http";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { iso } from "@/modules/crawling/adapters/shared/dates";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function tencent(source: SourceRecord): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  const selection = createPostingSelection();
  for (let page = 1; page <= 200; page++) {
    const data = await fetchJson(`https://careers.tencent.com/tencentcareer/api/post/Query?pageIndex=${page}&pageSize=100&language=zh-cn&area=cn`);
    if (data.Code !== 200 || !Array.isArray(data.Data?.Posts)) throw new Error("腾讯接口错误：" + clean(data.Message || data.Code));
    const rows = data.Data.Posts;
    const published = (j:any) => iso(j.PublishTime || j.PostDate || j.FirstPublishTime);
    const selected = rows.filter((j: any) => selection.accept(published(j), j.PostId));
    const parsed = await mapDetails<any, JobRecord>(selected, j => [j.PostId, null, published(j), j.RecruitPostName, j.LocationName], async j => {
      const detail = await fetchJson(`https://careers.tencent.com/tencentcareer/api/post/ByPostId?postId=${j.PostId}&language=zh-cn`);
      if (detail.Code !== 200 || !detail.Data) throw new Error(`腾讯职位详情失败：${j.PostId}`);
      const d = detail.Data;
      const url = `https://careers.tencent.com/jobdesc.html?postId=${j.PostId}`;
      return { externalId: clean(j.PostId), company: source.name, title: clean(j.RecruitPostName), canonicalUrl: url, applyUrl: url,
        location: clean(j.LocationName), department: [j.BGName, j.ProductName, j.CategoryName].filter(Boolean).join(" · "),
        description: stripHtml([d.Responsibility || j.Responsibility, d.Requirement, j.RequireWorkYearsName].filter(Boolean).join("\n\n")),
        postedAt: published(j) };
    });
    jobs.push(...parsed);
    if (!rows.length || page * 100 >= Number(data.Data.Count)) { completePostingScan(); return jobs; }
    if ((selection.stop(rows.map(published)) && rows.every((j:any) => !published(j)))) return jobs;
    // Do not stop on an old page: Tencent does not guarantee posting-date order.
  }
  throw new Error("腾讯职位分页超过上限");
}

export const adapter = defineAdapter({
  id: "tencent",
  crawl: source => tencent(source),
});
