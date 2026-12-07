import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Crawl-time filters an adapter may apply while listing (to skip detail requests).
 * The screening module sets them from the run's rules and search profile
 * (withScreeningRules); crawling never reads screening settings directly.
 */
export type CrawlFilters = {
  rejectForeignLocations: boolean;
  /** Undated postings taken per source and run. */
  undatedLimit: number;
  /** Postings whose "updated" date is older than this are skipped. */
  retentionDays: number;
};

/** Must equal the default coarse rules and search profile (asserted in tests/screening-settings.test.mjs). */
export const DEFAULT_CRAWL_FILTERS: CrawlFilters = { rejectForeignLocations: true, undatedLimit: 50, retentionDays: 7 };

const filters = new AsyncLocalStorage<CrawlFilters>();
export const currentCrawlFilters = () => filters.getStore() ?? DEFAULT_CRAWL_FILTERS;
export const withCrawlFilters = <T>(value: CrawlFilters, fn: () => T): T => filters.run(value, fn);
