import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson, fetchSource } from "@/modules/crawling/engine/http";
import { selectPostingRows } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { jobPostingJson, publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { jsonPost, ensureJd, jd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function gem(source: SourceRecord, account: string): Promise<JobRecord[]> {
  account ||= new URL(source.url).pathname.split("/").filter(Boolean)[0];
  if (!account) throw new Error("Gem 需要公司的招聘板地址");
  const query = "query JobBoardList($boardId: String!) { oatsExternalJobPostings(boardId: $boardId) { jobPostings { id extId title locations { name city isoCountry isRemote } job { department { name } locationType employmentType } } } }";
  const data = await fetchJson("https://jobs.gem.com/api/public/graphql/batch", jsonPost([{ operationName: "JobBoardList", variables: { boardId: account }, query }]));
  if (data[0]?.errors) throw new Error("Gem 公开职位接口错误");
  const rows = selectPostingRows(requireRows(data[0]?.data?.oatsExternalJobPostings?.jobPostings, "Gem"), () => null, row => row.extId);
  completePostingScan();
  return ensureJd(await mapDetails(rows, row => [row.extId, null, row.title], async row => {
    const url = `https://jobs.gem.com/${account}/${row.extId}`;
    const html = await (await fetchSource(url)).text();
    // Gem exposes the entire posting as its server-rendered description metadata.
    const description = html.match(/<meta\s+name="description"\s+content="([\s\S]*?)"\s*\/?\s*>/i)?.[1];
    if (!description || description.length < 150) throw new Error(`Gem 职位详情缺失：${row.extId}`);
    let published: string | null = null;
    try { published = date(jobPostingJson(html).datePosted); } catch { /* A description is enough to keep the job undated. */ }
    return { externalId: clean(row.extId), company: source.name, title: clean(row.title), canonicalUrl: url, applyUrl: url,
      location: row.locations.map((l: any) => [l.name, l.isoCountry].filter(Boolean).join(", ")).join(" · "), department: clean(row.job?.department?.name), employmentType: clean(row.job?.employmentType), workplaceType: clean(row.job?.locationType),
      description: jd(description), postedAt: published };
  }));
}

export const adapter = defineAdapter({
  id: "gem",
  match: url => url.hostname === "jobs.gem.com",
  crawl: (source, ctx) => gem(source, ctx.account),
});
