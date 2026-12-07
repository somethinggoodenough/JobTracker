import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson, stripHtml } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { iso } from "@/modules/crawling/adapters/shared/dates";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function amazon(source: SourceRecord): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  const selection = createPostingSelection();
  for (let offset = 0; offset < 10000; offset += 100) {
    const data = await fetchJson(`https://www.amazon.jobs/en/search.json?offset=${offset}&result_limit=100&sort=recent`);
    if (data.error) throw new Error(JSON.stringify(data.error));
    const page = data.jobs;
    if (!Array.isArray(page)) throw new Error("Amazon 返回结构已变更：缺少 jobs");
    for (const j of page) {
      const date = iso(j.posted_date);
      if (!selection.accept(date, j.id_icims || j.id)) continue;
      const url = new URL(j.job_path, "https://www.amazon.jobs").toString();
      jobs.push({ externalId: clean(j.id_icims || j.id), company: source.name, title: clean(j.title),
        canonicalUrl: url, applyUrl: j.url_next_step || url, location: clean(j.normalized_location || j.location),
        department: clean(j.business_category === "aws" ? "AWS" : j.job_category), employmentType: clean(j.job_schedule_type),
        description: stripHtml([j.description, "Basic qualifications", j.basic_qualifications, "Preferred qualifications", j.preferred_qualifications].join("\n")), postedAt: date });
    }
    if (!page.length || offset + page.length >= Number(data.hits)) { completePostingScan(); break; }
    if (selection.stop(page.map((j:any) => iso(j.posted_date)))) break;
    if (offset === 9900) throw new Error("Amazon 最近职位超过 10,000 条分页上限，需要缩小查询范围");
  }
  return jobs;
}

export const adapter = defineAdapter({
  id: "amazon",
  crawl: source => amazon(source),
});
