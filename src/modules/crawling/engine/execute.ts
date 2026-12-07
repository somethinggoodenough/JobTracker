import { isBuiltInBoard } from "@/modules/catalog";
import type { SourceRecord } from "@/modules/crawling/adapters/types";
import { crawlSource } from "@/modules/crawling/crawl-source";
import { crawlPerformance, type CrawlMetrics } from "./performance";
import { detailCache } from "./detail-cache";
import type { PostingScan } from "./posting-ledger";

export const sourceNamespace = (source: SourceRecord) => JSON.stringify([1, source.id, source.name, source.url, source.adapter]);

export { isBuiltInBoard };

export function executeCrawl(db: D1Database, source: SourceRecord, performance: NonNullable<ReturnType<typeof crawlPerformance.getStore>>) {
  return crawlPerformance.run(performance, () => detailCache.run({ db, namespace: sourceNamespace(source) }, () => crawlSource(source)));
}

export type LocalCrawlResult = { jobs: Awaited<ReturnType<typeof crawlSource>>; warnings?: string[]; metrics?: CrawlMetrics; postingScan?: PostingScan;
  error?: string; sourceDeadline?: boolean; heapPeakMb?: number };
