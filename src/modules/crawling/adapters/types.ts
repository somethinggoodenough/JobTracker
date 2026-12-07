import type { DateKind, FreshnessResult } from "@/modules/crawling/engine/posting-ledger";
import type { AdapterId } from "@/modules/crawling/adapters/registry";

/** Adapter id stored in sources.adapter. */
export type SourceAdapter = AdapterId;

/** One job posting as produced by an adapter, before storage and screening. */
export type JobRecord = {
  externalId: string;
  company: string;
  title: string;
  canonicalUrl: string;
  applyUrl?: string | null;
  location: string;
  workplaceType?: string | null;
  employmentType?: string | null;
  department?: string | null;
  salary?: string | null;
  description: string;
  postedAt?: string | null;
  dateKind?: DateKind;
  freshness?: FreshnessResult;
};

/** A configured job source as the crawler sees it (row of the `sources` table). */
export type SourceRecord = {
  id: number;
  name: string;
  url: string;
  /** Adapter id persisted in sources.adapter. "auto" = detect from the URL. */
  adapter: string;
};

export type CrawlBatch = JobRecord[] & { warnings?: string[] };

export type AdapterContext = {
  /**
   * Tenant/account from the company catalog (e.g. Eightfold domain, Moka org id).
   * "" when the source has no catalog profile or the adapter was auto-detected.
   */
  account: string;
  /** API URL produced by the adapter's `fetchUrl` from the source URL (or the URL itself). */
  fetchUrl: string;
  /** Crawl another source through the full pipeline (e.g. a generic page that links to an ATS). */
  crawlSource(source: SourceRecord): Promise<CrawlBatch>;
};

export type Adapter<Id extends string = string> = {
  /** Persisted in sources.adapter — never rename an existing id. */
  id: Id;
  /**
   * URL auto-detection for sources added with adapter "auto". The registry array order
   * is the detection priority.
   */
  match?(url: URL): boolean;
  /** Rewrites both the stored and the fetched URL; checked before `match` (miHoYo boards). */
  canonicalize?(url: URL): string | null;
  /** Rewrites a public board URL to the API URL passed as ctx.fetchUrl. */
  fetchUrl?(url: URL): string | null;
  /**
   * Board adapters (true) run after URL resolution and receive ctx.fetchUrl. Company
   * adapters (default) are called directly with the catalog account.
   */
  resolvesUrl?: boolean;
  crawl(source: SourceRecord, ctx: AdapterContext): Promise<JobRecord[] | CrawlBatch>;
};

export const defineAdapter = <const Id extends string>(adapter: Adapter<Id>) => adapter;
