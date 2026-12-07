// Public API of @/modules/crawling. Code outside this module imports only from here.
export type { JobRecord, SourceAdapter, SourceRecord } from "./adapters/types";
export { crawlSource, normalizeSource } from "./crawl-source";
export { executeCrawl, isBuiltInBoard } from "./engine/execute";
export type { LocalCrawlResult } from "./engine/execute";
export { DEFAULT_CRAWL_FILTERS, withCrawlFilters } from "./engine/filters";
export { mapPool } from "./engine/http";
export { LOCAL_CRAWLER_CAPACITY, crawlMetrics, crawlPerformance, requestLimiter } from "./engine/performance";
export type { CrawlMetrics, LocalCrawlerHealth } from "./engine/performance";
export { hasPublicationDate, isCrawlCandidate } from "./engine/policy";
export { backfillPostingLedger, classifyFreshness, copyPostingScan, freshnessRank, ledger, normalizePostingKey, postingContext, readPostingLedger, savePostingSnapshot } from "./engine/posting-ledger";
export type { Freshness, FreshnessReason, PostingSnapshot } from "./engine/posting-ledger";
export { currentCrawlWindow, dayWindow, isInCrawlWindow, publicationTime, withCrawlWindow } from "./engine/window";
export { WORKDAY_REQUEST_GAP_MS, WorkdayRateLimitError, isWorkdayHost, readWorkdayCooldown, saveWorkdayCooldown } from "./engine/workday-rate-limit";
export type { WorkdayRateLimit } from "./engine/workday-rate-limit";
export { adapterIds, getAdapter, isAdapterId, type AdapterId } from "./adapters/registry";

