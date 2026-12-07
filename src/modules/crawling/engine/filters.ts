import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Crawl-time filters an adapter may apply while listing (to skip detail requests).
 * The screening module sets them from the run's coarse rules (withScreeningRules);
 * crawling never reads screening settings directly.
 */
export type CrawlFilters = { rejectForeignLocations: boolean };

/** Must equal DEFAULT_SCREENING.coarse (asserted in tests/screening-settings.test.mjs). */
export const DEFAULT_CRAWL_FILTERS: CrawlFilters = { rejectForeignLocations: true };

const filters = new AsyncLocalStorage<CrawlFilters>();
export const currentCrawlFilters = () => filters.getStore() ?? DEFAULT_CRAWL_FILTERS;
export const withCrawlFilters = <T>(value: CrawlFilters, fn: () => T): T => filters.run(value, fn);
