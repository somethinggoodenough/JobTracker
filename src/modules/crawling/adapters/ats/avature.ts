import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { fetchSource, stripHtml } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { record, jd } from "@/modules/crawling/adapters/shared/career-page";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export function htmlDiv(html: string, start: number): string {
  if (start < 0) throw new Error("职位描述容器缺失");
  const tags = /<\/?div\b[^>]*>/gi;
  tags.lastIndex = start;
  let depth = 0;
  for (let m; (m = tags.exec(html));) {
    if (m[0].startsWith("</")) { if (--depth === 0) return html.slice(start, tags.lastIndex); }
    else depth++;
  }
  throw new Error("职位描述 HTML 不完整");
}

export function lenovoListing(html: string) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const rows = [...html.matchAll(/<article\b[^>]*class=["'][^"']*article--result\b[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi)].map(m => {
    const link = m[1].match(/<a\b[^>]*href=["']([^"']*\/JobDetail\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!link) throw new Error("Lenovo 列表缺少职位详情链接");
    const date = m[1].match(/Posted\s+(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
    const month = date ? months.indexOf(date[2]) : -1;
    const subtitle = m[1].match(/class=["']article__header__text__subtitle["'][^>]*>([\s\S]*?)<\/div>/)?.[1] || "";
    return { url: link[1].replaceAll("&amp;", "&"), title: stripHtml(link[2]),
      location: stripHtml(subtitle.match(/<span[^>]*>([\s\S]*?)<\/span>/)?.[1] || "") || "未注明",
      date: date && month >= 0 ? `${date[3]}-${String(month + 1).padStart(2, "0")}-${date[1].padStart(2, "0")}` : null };
  });
  if (!rows.length && !/No (?:jobs|results|positions)|0 jobs|0 results/i.test(stripHtml(html))) throw new Error("Lenovo 列表结构改变或访问受限");
  return rows;
}

export async function avature(source: SourceRecord): Promise<JobRecord[]> {
  const select = createPostingSelection(), jobs: JobRecord[] = [];
  let previous = "";
  for (let offset = 0; offset < 10000;) {
    const url = new URL(source.url);
    url.search = new URLSearchParams({ jobOffset: String(offset), jobRecordsPerPage: "10", jobSort: "schemaField_3_37_3", jobSortDirection: "DESC" }).toString();
    const rows = lenovoListing(await (await fetchSource(url.href)).text());
    const key = rows.map(r => r.url).join("|");
    if (key && key === previous) throw new Error("Lenovo 翻页返回重复页面");
    previous = key;
    jobs.push(...await mapDetails(rows.filter(j => select.accept(j.date, new URL(j.url, source.url).pathname.split("/").filter(Boolean).at(-1))), j => [j.url, null, j.date, j.title, j.location], async j => {
      const url = new URL(j.url, source.url).href, html = await (await fetchSource(url)).text();
      const heading = html.indexOf("Description and Requirements");
      if (heading < 0) throw new Error("Lenovo 职位详情缺少职责要求部分");
      const start = html.indexOf('<div class="article__content__view__field__value"', heading);
      return record(source, new URL(url).pathname.split("/").filter(Boolean).at(-1), j.title, url, jd(htmlDiv(html, start)), j.location, j.date);
    }));
    // The official jobSort key is the posted-date field.
    if (!rows.length || rows.length < 10) { completePostingScan(); return jobs; }
    if (select.stop(rows.map(j => j.date))) return jobs;
    offset += rows.length;
  }
  throw new Error("Lenovo 分页超过上限");
}

export const adapter = defineAdapter({
  id: "avature",
  crawl: source => avature(source),
});
