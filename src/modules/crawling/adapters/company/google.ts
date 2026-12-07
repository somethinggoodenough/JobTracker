import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchSource, stripHtml } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { iso } from "@/modules/crawling/adapters/shared/dates";
import { defineAdapter } from "@/modules/crawling/adapters/types";

// Google's public server-rendered data is JSON; do not execute remote JavaScript.
export function parseGoogle(html: string, source: SourceRecord): { jobs: JobRecord[]; total: number } {
  const block = html.match(/AF_initDataCallback\(\{key: 'ds:1',[\s\S]*?data:([\s\S]*?), sideChannel:/);
  if (!block) throw new Error("Google 页面数据结构已变更，未找到公开职位数据");
  const data = JSON.parse(block[1]);
  if (!Array.isArray(data[0])) return { jobs: [], total: Number(data[2] || 0) };
  return { total: Number(data[2] || 0), jobs: data[0].map((j: any[]) => {
    if (!j[0] || !j[1]) throw new Error("Google 职位字段结构已变更");
    const url = `https://www.google.com/about/careers/applications/jobs/results/${j[0]}`;
    return { externalId: clean(j[0]), company: clean(j[7]) || source.name, title: clean(j[1]), canonicalUrl: url,
      applyUrl: url, location: (j[9] ?? []).map((l: any[]) => l[0]).filter(Boolean).join(" · ") || "未注明",
      description: stripHtml([j[10]?.[1], j[4]?.[1], j[3]?.[1]].filter(Boolean).join("\n")),
      postedAt: iso(j[12]?.[0]) };
  }) };
}

export async function google(source: SourceRecord): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  const selection = createPostingSelection();
  for (let page = 1; page <= 250; page++) {
    const url = new URL(source.url); url.searchParams.set("sort_by", "date"); url.searchParams.set("page", String(page));
    const parsed = parseGoogle(await (await fetchSource(url.toString())).text(), source);
    jobs.push(...parsed.jobs.filter(j => selection.accept(j.postedAt, j.externalId)));
    if (!parsed.jobs.length || page * 20 >= parsed.total) { completePostingScan(); return jobs; }
    if (selection.stop(parsed.jobs.map(j => j.postedAt))) return jobs;
  }
  throw new Error("Google 分页超过 250 页，请缩小查询范围");
}

export const adapter = defineAdapter({
  id: "google",
  crawl: source => google(source),
});
