import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan, ID_SCAN_PAGES, ledger } from "@/modules/crawling/engine/posting-ledger";
import { requireRows } from "@/modules/crawling/engine/career-session";
import { jsonPost, jd, content, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function tiktok(source: SourceRecord): Promise<JobRecord[]> {
  const tracked = !!ledger.getStore(), selection = createPostingSelection(), jobs: JobRecord[] = [];
  for (let page = 0; page < (tracked ? ID_SCAN_PAGES : 1); page++) {
    const data = await fetchJson("https://api.lifeattiktok.com/api/v1/public/supplier/search/job/posts", {
      ...jsonPost({ recruitment_id_list: [], job_category_id_list: [], subject_id_list: [], location_code_list: [], keyword: "", limit: 50, offset: page * 50 }),
      headers: { "content-type": "application/json", "website-path": "tiktok", origin: "https://lifeattiktok.com", referer: "https://lifeattiktok.com/" },
    });
    if (data.code !== 0) throw new Error(`TikTok 接口错误：${clean(data.message || data.code)}`);
    const rows = requireRows(data.data?.job_post_list, "TikTok");
    for (const row of rows) {
      if (!selection.accept(null, row.id)) continue;
      const url = `https://lifeattiktok.com/search/${row.id}`, cities: string[] = [];
      for (let city = row.city_info; city; city = city.parent) if (city.en_name || city.name) cities.push(city.en_name || city.name);
      jobs.push({ externalId: clean(row.id), company: source.name, title: clean(row.title), canonicalUrl: url, applyUrl: url,
        location: cities.join(", "), employmentType: clean(row.recruit_type?.en_name || row.recruit_type?.name), department: clean(row.job_category?.en_name),
        description: jd(row.recruit_type?.en_name, content(row.description, row.requirement)), postedAt: null });
    }
    if (rows.length < 50 || data.data?.has_more === false) { completePostingScan(); break; }
    if (selection.stop(rows.map(() => null))) break;
  }
  return ensureJd(jobs);
}

export const adapter = defineAdapter({
  id: "tiktok",
  match: url => url.hostname === "lifeattiktok.com",
  crawl: source => tiktok(source),
});
