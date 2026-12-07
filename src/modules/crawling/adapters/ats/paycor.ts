import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchSource, stripHtml } from "@/modules/crawling/engine/http";
import { selectPostingRows } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { iso } from "@/modules/crawling/adapters/shared/dates";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function paycor(source: SourceRecord): Promise<JobRecord[]> {
  const html = await (await fetchSource(source.url)).text();
  const block = html.match(/window\.__AYAR_CAREER_JOBS__\s*=\s*(\[[\s\S]*?\]);/);
  if (!block) throw new Error("Ayar Labs 公开职位数据结构已变更");
  const selected = selectPostingRows<any>(JSON.parse(block[1]), j => iso(j.datePosted), j => j.id);
  completePostingScan();
  return selected.map((j: any) => ({ externalId: clean(j.id), company: source.name,
    title: clean(j.title), canonicalUrl: clean(j.url), applyUrl: clean(j.url),
    location: [j.city, j.state, j.country].filter(Boolean).join(", "), department: clean(j.department),
    employmentType: clean(j.employmentType), description: stripHtml(j.summary), postedAt: iso(j.datePosted) }));
}

export const adapter = defineAdapter({
  id: "paycor",
  crawl: source => paycor(source),
});
