import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { careerSession, publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { jsonPost, names, jd, content, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function feishu(source: SourceRecord, account: string): Promise<JobRecord[]> {
  const origin = new URL(source.url).origin, session = careerSession();
  await (await session.fetch(source.url)).text();
  const headers: Record<string, string> = { "content-type": "application/json", origin, referer: source.url };
  const csrf = await (await session.fetch(`${origin}/api/v1/csrf/token`, { ...jsonPost({ portal_entrance: 1 }), headers })).json() as any;
  if (csrf.code !== 0 || !csrf.data?.token) throw new Error("飞书招聘匿名会话初始化失败");
  headers["x-csrf-token"] = headers["x-csrftoken"] = csrf.data.token;
  const selection = createPostingSelection(), jobs: JobRecord[] = [];
  for (let offset = 0; offset < 10000; offset += 50) {
    const body = { keyword: source.name.includes("Seed") ? "Seed" : "", limit: 50, offset, job_category_id_list: [], location_code_list: [], recruitment_id_list: [], job_function_id_list: [], portal_type: Number(account || (origin === "https://jobs.bytedance.com" ? 3 : 6)), portal_entrance: 1 };
    const data = await (await session.fetch(`${origin}/api/v1/search/job/posts`, { ...jsonPost(body), headers })).json() as any;
    if (data.code !== 0) throw new Error(`飞书招聘接口错误：${clean(data.message || data.code)}`);
    const rows = requireRows(data.data?.job_post_list, "飞书招聘");
    for (const row of rows) if (selection.accept(date(row.publish_time), row.id)) {
      const prefix = new URL(source.url).pathname.split("/position")[0].replace(/\/$/, "");
      const url = `${origin}${prefix}/position/${encodeURIComponent(row.id)}/detail`;
      const type = [row.recruit_type?.parent?.name, row.recruit_type?.name || row.recruit_type?.en_name].filter(Boolean).join(" · ");
      jobs.push({ externalId: clean(row.id), company: source.name, title: clean(row.title), canonicalUrl: url, applyUrl: url,
        location: names(row.city_list, "name", "en_name") || clean(row.city_info?.name || row.city_info?.en_name) || "未注明",
        employmentType: type, department: clean(row.job_function?.name || row.job_category?.name),
        description: jd(type && `招聘类别：${type}`, content(row.description, row.requirement)), postedAt: date(row.publish_time) });
    }
    if (!rows.length || offset + rows.length >= Number(data.data.count ?? data.data.total ?? Infinity) || rows.length < 50) { completePostingScan(); return ensureJd(jobs); }
    if (selection.stop(rows.map(r => date(r.publish_time)))) return ensureJd(jobs);
  }
  throw new Error("飞书招聘分页超过 10000 条，请缩小范围");
}

export const adapter = defineAdapter({
  id: "feishu",
  match: url => url.hostname.endsWith(".jobs.feishu.cn") || url.hostname === "jobs.bytedance.com",
  crawl: (source, ctx) => feishu(source, ctx.account),
});
