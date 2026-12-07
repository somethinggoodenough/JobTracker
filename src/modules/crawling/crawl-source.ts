import type { JobRecord } from "@/modules/crawling/adapters/types";
import { companyProfile } from "@/modules/catalog/company-profile";
import { currentCrawlWindow, withCrawlWindow } from "@/modules/crawling/engine/window";
import { hasPublicationDate, isCrawlCandidate, selectPostingRows } from "@/modules/crawling/engine/policy";
import { ledger } from "@/modules/crawling/engine/posting-ledger";
import { adapters, getAdapter, type AdapterId } from "@/modules/crawling/adapters/registry";
import type { CrawlBatch, SourceRecord } from "@/modules/crawling/adapters/types";

/**
 * Resolve a source URL to an adapter and the URL to fetch. With "auto", adapters are
 * tried in registry order (`canonicalize` first, then `match`); unmatched URLs stay "auto"
 * (generic page crawl).
 */
export function normalizeSource(input: string, requested: string = "auto") {
  const parsed = new URL(input.trim());
  for (const adapter of adapters) {
    if (!adapter.canonicalize || (requested !== "auto" && requested !== adapter.id)) continue;
    const canonical = adapter.canonicalize(parsed);
    if (canonical) return { adapter: adapter.id as AdapterId, fetchUrl: canonical, canonicalInput: canonical };
  }
  parsed.hash = "";
  const adapterId = requested === "auto"
    ? adapters.find(adapter => adapter.match?.(parsed))?.id ?? "auto"
    : requested;
  const fetchUrl = getAdapter(adapterId)?.fetchUrl?.(parsed) ?? parsed.toString();
  return { adapter: adapterId as AdapterId, fetchUrl, canonicalInput: parsed.toString() };
}

async function crawlRaw(source: SourceRecord): Promise<CrawlBatch> {
  const profile = companyProfile(source);
  if (profile && "unavailableReason" in profile && profile.unavailableReason) throw new Error(profile.unavailableReason);
  if (profile) source = { ...source, url: profile.url, adapter: profile.adapter };
  // Company adapters are called directly with the catalog account; board adapters
  // (resolvesUrl) go through URL resolution first.
  const direct = getAdapter(source.adapter);
  if (direct && !direct.resolvesUrl) {
    const account = profile && "account" in profile ? profile.account ?? "" : "";
    return direct.crawl(source, { account, fetchUrl: source.url, crawlSource });
  }
  const resolved = normalizeSource(source.url, source.adapter);
  const adapter = getAdapter(resolved.adapter);
  if (!adapter) throw new Error(`未知的来源适配器：${resolved.adapter}`);
  return adapter.crawl(adapter.resolvesUrl ? source : { ...source, adapter: resolved.adapter },
    { account: "", fetchUrl: resolved.fetchUrl, crawlSource });
}

export async function crawlSource(source: SourceRecord): Promise<CrawlBatch> {
  return withCrawlWindow(currentCrawlWindow(), async () => {
  const jobs = await crawlRaw(source);
  const context = ledger.getStore();
  const warnings = [...(jobs.warnings ?? [])];
  const date = (job: JobRecord) => job.postedAt;
  const kind = (job: JobRecord) => job.dateKind;
  const key = (job: JobRecord) => job.externalId || job.canonicalUrl;
  const selected = selectPostingRows(jobs, date, key, kind, !context?.rowsSeen);
  if (context?.untracked || !context && jobs.some(job => !hasPublicationDate(job.postedAt))) warnings.push("未提供发布日期，无法追踪新增");
  return Object.assign(selected.filter(job => isCrawlCandidate(job.postedAt, job.dateKind)).map(job =>
    hasPublicationDate(job.postedAt) ? job : { ...job, postedAt: null }), warnings.length ? { warnings } : {});
  });
}
