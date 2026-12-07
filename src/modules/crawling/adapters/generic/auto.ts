import type { JobRecord } from "@/modules/crawling/adapters/types";
import type { CrawlBatch, SourceRecord } from "@/modules/crawling/adapters/types";
import { fetchSource } from "@/modules/crawling/engine/http";
import { jsonLd } from "@/modules/crawling/adapters/generic/jsonld";
import { defineAdapter } from "@/modules/crawling/adapters/types";

function discoverAtsUrl(html: string, baseUrl: string) {
  const decoded = html.replace(/&amp;/g, "&").replace(/\\u002F/g, "/");
  const urls = [...decoded.matchAll(/https?:\\?\/\\?\/[a-z0-9._-]+(?:greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|workable\.com)[^"'<>\s\\]*/gi)]
    .map((match) => match[0].replace(/\\\//g, "/"));
  if (urls.length) return urls[0];
  for (const match of decoded.matchAll(/href=["']([^"']+)["']/gi)) {
    try {
      const candidate = new URL(match[1], baseUrl).toString();
      if (/(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|workable\.com)/i.test(candidate)) return candidate;
    } catch {}
  }
  return null;
}

export async function genericPage(source: SourceRecord, crawlSource: (source: SourceRecord) => Promise<CrawlBatch>): Promise<JobRecord[]> {
  const response = await fetchSource(source.url);
  const finalUrl = response.url || source.url;
  const html = await response.text();
  const direct = jsonLd(html, source);
  if (direct.length) return direct;
  const atsUrl = discoverAtsUrl(html, finalUrl);
  if (atsUrl && atsUrl !== source.url) return crawlSource({ ...source, url: atsUrl, adapter: "auto" });
  const links = new Set<string>();
  for (const match of html.matchAll(/href=["']([^"']+)["']/gi)) {
    try {
      const candidate = new URL(match[1], finalUrl);
      if (/job|career|position|opening|vacanc/i.test(candidate.pathname + candidate.search)) links.add(candidate.toString());
    } catch {}
    if (links.size >= 50) break;
  }
  const results: JobRecord[] = [];
  const values = [...links];
  for (let i = 0; i < values.length; i += 6) {
    const batch = await Promise.all(values.slice(i, i + 6).map(async (url) => {
      try { const page = await fetchSource(url); return jsonLd(await page.text(), { ...source, url }); } catch { return []; }
    }));
    results.push(...batch.flat());
  }
  if (!results.length) throw new Error("页面可访问，但未发现受支持的 ATS、JobPosting JSON-LD 或职位详情链接");
  return results;
}

export const adapter = defineAdapter({
  id: "auto",
  resolvesUrl: true,
  crawl: (source, ctx) => genericPage(source, ctx.crawlSource),
});
