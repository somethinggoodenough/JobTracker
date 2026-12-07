import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan, ledger } from "@/modules/crawling/engine/posting-ledger";
import { careerSession, publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { createDecipheriv } from "node:crypto";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { jsonPost, jd, content, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

// Moka's own public frontend decodes anonymous job responses with the returned key
// and the public page's aesIv. This is transport encoding, not an account credential.
export function decodeMoka(body: any, iv: string) {
  if (!body?.necromancer) return body;
  if (typeof body.necromancer !== "string" || body.necromancer.length !== 16 || iv.length !== 16) throw new Error("Moka 公开响应编码已改变");
  const decipher = createDecipheriv("aes-128-cbc", Buffer.from(body.necromancer), Buffer.from(iv));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body.data, "base64")), decipher.final()]).toString("utf8"));
}

export async function moka(source: SourceRecord, account: string): Promise<JobRecord[]> {
  const session = careerSession(), html = await (await session.fetch(source.url)).text();
  const value = html.match(/<input[^>]*id="init-data"[^>]*value="([\s\S]*?)"[^>]*>/)?.[1];
  if (!value) throw new Error("Moka 公开招聘配置缺失");
  const config = JSON.parse(value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
  const parts = new URL(source.url).pathname.split("/").filter(Boolean), orgId = account || parts[1], siteId = Number(parts[2]);
  if (!config.aesIv || !orgId || !siteId) throw new Error("Moka 站点参数缺失");
  const selection = createPostingSelection(), jobs: JobRecord[] = [];
  for (let offset = 0; offset < 10000; offset += 50) {
    const response = await session.fetch("https://app.mokahr.com/api/outer/ats-apply/website/jobs", jsonPost({ orgId, siteId, limit: 50, offset, locale: "zh-CN" }));
    const envelope = decodeMoka(await response.json(), config.aesIv);
    if (envelope.code !== 0 || !envelope.success) throw new Error(`Moka 接口错误：${clean(envelope.msg || envelope.code)}`);
    const data = envelope.data, chinaDate = (value: unknown) => date(typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(value) ? `${value}+08:00` : value);
    const rows = requireRows(data?.jobs, "Moka");
    jobs.push(...await mapDetails(rows.filter(row => selection.accept(chinaDate(row.publishedAt), row.id)),
      row => [row.id, row.updatedAt, row.publishedAt, row.title], async row => {
      const detailResponse = await session.fetch("https://app.mokahr.com/api/outer/ats-apply/website/job", jsonPost({ orgId, siteId, jobId: row.id, locale: "zh-CN" }));
      const detail = decodeMoka(await detailResponse.json(), config.aesIv);
      if (detail.code !== 0 || !detail.data?.jobDescription) throw new Error(`Moka 完整 JD 缺失：${row.id}`);
      const d = detail.data;
      const url = `${source.url.replace(/\/$/, "")}#/job/${encodeURIComponent(row.id)}`;
      return { externalId: clean(row.id), company: source.name, title: clean(row.title), canonicalUrl: url, applyUrl: url,
        location: (d.locations ?? row.locations ?? []).map((l: any) => [l.country, l.provinceName, l.cityName].filter(Boolean).join(" ")).join(" · "), department: clean(row.department?.name), employmentType: clean(d.commitment),
        description: jd(d.commitment, content(d.jobDescription)), postedAt: chinaDate(row.publishedAt) };
    }, 3));
    // Prioritized/pinned postings make this list unsorted by publication date.
    if (!rows.length || offset + rows.length >= Number(data.jobStats?.total) || rows.length < 50) { completePostingScan(); return ensureJd(jobs); }
    if (ledger.getStore() ? selection.stop(rows.map(row => chinaDate(row.publishedAt)), true) : rows.every(row => !row.publishedAt)) return ensureJd(jobs);
  }
  throw new Error("Moka 招聘分页超过上限");
}

export const adapter = defineAdapter({
  id: "moka",
  match: url => (url.hostname === "app.mokahr.com" || url.hostname === "recruitment.metax-tech.com")
    && /^\/(?:(?:campus|social)-recruitment|apply)\//.test(url.pathname),
  crawl: (source, ctx) => moka(source, ctx.account),
});
