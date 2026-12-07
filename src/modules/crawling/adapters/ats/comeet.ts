import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson, fetchSource, mapPool, stripHtml } from "@/modules/crawling/engine/http";
import { selectPostingRows } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { iso } from "@/modules/crawling/adapters/shared/dates";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function comeet(source: SourceRecord): Promise<JobRecord[]> {
  const html = await (await fetchSource(source.url)).text();
  const endpoint = html.match(/(?:CAREER_API_URL|careerApiUrl)\s*=\s*['"]([^'"]+)['"]/)?.[1];
  if (!endpoint) throw new Error("VAST Data 官网未公布 Comeet 职位地址");
  const url = new URL(endpoint);
  if (!/^www\.comeet\.co$/.test(url.host) || !url.pathname.startsWith("/careers-api/")) throw new Error("Comeet 地址不在已验证的招聘域名");
  const jobs = await fetchJson(url.toString());
  if (!Array.isArray(jobs)) throw new Error("Comeet 返回结构已变更");
  const selected = selectPostingRows<any>(jobs.filter(j => !j.is_internal), j => iso(j.time_published || j.date_posted), j => j.uid);
  completePostingScan();
  return mapPool<any,JobRecord>(selected, async j => {
    let d = j;
    if (!j.details?.length) { const detailUrl = new URL(url); detailUrl.pathname += `/${encodeURIComponent(j.uid)}`; d = await fetchJson(detailUrl.toString()); }
    const location = d.location || j.location || {};
    const canonical = d.url_active_page || d.url_comeet_hosted_page || j.url_active_page || j.url_comeet_hosted_page || source.url;
    return { externalId: clean(j.uid || d.uid), company: source.name, title: clean(d.name || j.name), canonicalUrl: canonical, applyUrl: canonical,
      location: typeof location === "string" ? location : [location.city,location.state,location.country].filter(Boolean).join(", ") || "未注明",
      employmentType: clean(d.employment_type || j.employment_type), department: clean(d.department || j.department),
      description: stripHtml((d.details || []).map((s:any) => `${s.name || ""}\n${s.value || ""}`).join("\n\n")), postedAt: iso(d.time_published || d.date_posted || j.time_published || j.date_posted) };
  });
}

export const adapter = defineAdapter({
  id: "comeet",
  crawl: source => comeet(source),
});
