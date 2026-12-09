import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { requireRows } from "@/modules/crawling/engine/career-session";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { record, jd } from "@/modules/crawling/adapters/shared/career-page";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function shlab(source: SourceRecord): Promise<JobRecord[]> {
  const select = createPostingSelection(), jobs: JobRecord[] = [];
  const mode = source.url.includes("social") ? "social" : "campus";
  let token = "";
  for (let page = 0; page < 100; page++) {
    const url = new URL("/api/getJobList", source.url);
    url.search = new URLSearchParams({ mode, limit: "7", ...(token ? { page_token: token } : {}) }).toString();
    const data = await fetchJson(url.href);
    if (data.errno !== 0) throw new Error(`上海人工智能实验室接口错误：${clean(data.errmsg || data.errno)}`);
    const rows = requireRows(data.data?.items, "SHLAB");
    for (const j of rows) if (select.accept(null, j.id)) jobs.push({
      ...record(source, j.id, j.title, new URL(`/joinus/detail/${j.id}?mode=${mode}`, source.url).href,
        jd(j.description, j.requirement), [j.address?.country?.name?.zh_cn, j.address?.city?.name?.zh_cn].filter(Boolean).join(" · ")),
      // Names are bilingual objects ({ zh_cn, en_us }); an older shape used a plain string.
      employmentType: clean(j.job_recruitment_type?.name?.zh_cn),
      department: clean(typeof j.job_department?.name === "object" ? j.job_department.name?.zh_cn || j.job_department.name?.en_us : j.job_department?.name),
    });
    if (!data.data.has_more || !rows.length) { completePostingScan(); return jobs; }
    if (select.stop(rows.map(() => null))) return jobs;
    const next = clean(data.data.page_token);
    if (!next || next === token) throw new Error("SHLAB 翻页游标缺失或重复");
    token = next;
  }
  throw new Error("SHLAB 分页超过上限");
}

export const adapter = defineAdapter({
  id: "shlab",
  match: url => url.hostname === "www.shlab.org.cn",
  crawl: source => shlab(source),
});
