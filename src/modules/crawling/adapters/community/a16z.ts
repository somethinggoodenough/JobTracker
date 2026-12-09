import type { CrawlBatch, JobRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchSource, stripHtml } from "@/modules/crawling/engine/http";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { selectPostingRows } from "@/modules/crawling/engine/policy";
import { throwIfSyncCancelled } from "@/shared/lib/cancellation";
import { defineAdapter } from "@/modules/crawling/adapters/types";

/**
 * a16z portfolio job board (jobs.a16z.com). The list page embeds its first page of results
 * (the 25 most recent postings across portfolio companies) as JSON in the Next.js payload,
 * including each posting's company name; the job's own page carries the full JD.
 * The board is a list of other companies' jobs, so `company` is the hiring company, never "a16z".
 * Later pages load client-side and are not read, so the scan is never marked complete.
 */
const BOARD = "https://jobs.a16z.com";

export type A16zListing = {
  external_id: string; ats_posting_id: string; title: string; apply_url: string; location: string; company_name: string;
  company_slug: string; posted_at: string; department?: string | null; employment_type?: string | null; workplace_type?: string | null;
  remote?: boolean; compensation_summary?: string | null; is_internship?: boolean;
};

/** Joins the Next.js flight chunks embedded in the page. */
function flightText(html: string) {
  return [...html.matchAll(/self\.__next_f\.push\(\[\d+,("(?:[^"\\]|\\.)*")\]\)/g)].map(match => {
    try { return JSON.parse(match[1]) as string; } catch { return ""; }
  }).join("");
}

/** The balanced JSON value starting at `start` ({…} or […]). */
function jsonAt(text: string, start: number): unknown {
  let depth = 0, inString = false;
  for (let p = start; p < text.length; p++) {
    const c = text[p];
    if (inString) { if (c === "\\") p++; else if (c === '"') inString = false; continue; }
    if (c === '"') inString = true;
    else if (c === "{" || c === "[") depth++;
    else if ((c === "}" || c === "]") && --depth === 0) return JSON.parse(text.slice(start, p + 1));
  }
  throw new Error("a16z 职位数据不完整");
}

/** The listings embedded in the board page, with the detail-page path for each. */
export function a16zListings(html: string): (A16zListing & { path: string | null })[] {
  const text = flightText(html), start = text.indexOf('{"jobs":[');
  if (start < 0) throw new Error("a16z 页面结构已改变：未找到职位数据");
  const data = jsonAt(text, start) as { jobs?: unknown };
  if (!Array.isArray(data.jobs)) throw new Error("a16z 页面结构已改变：职位列表缺失");
  const paths = new Map<string, string>();
  for (const match of html.matchAll(/href="(\/jobs\/[^/"]+\/([^/"]+?)--[^/"]*)"/g)) paths.set(match[2], match[1]);
  return (data.jobs as A16zListing[]).filter(job => clean(job?.title) && clean(job?.company_name) && clean(job?.external_id))
    .map(job => ({ ...job, path: paths.get(clean(job.ats_posting_id)) ?? null }));
}

/** The JD from a job page: the "About the role" article. */
export function a16zDescription(html: string): string {
  const article = html.match(/<article\b[^>]*aria-labelledby="about-role"[^>]*>([\s\S]*?)<\/article>/i)?.[1] ?? "";
  const body = article.match(/<div class="prose-job">([\s\S]*)$/i)?.[1] ?? "";
  return stripHtml(body);
}

/** The posting's own page on the company's ATS (Ashby apply links end in /application). */
const postingUrl = (applyUrl: string) => clean(applyUrl).replace(/\/application\/?$/, "");

export function a16zRecord(job: A16zListing, description: string): JobRecord {
  const url = postingUrl(job.apply_url);
  return {
    externalId: clean(job.external_id), company: clean(job.company_name), title: clean(job.title),
    canonicalUrl: url, applyUrl: clean(job.apply_url) || url, location: clean(job.location) || "未注明",
    workplaceType: clean(job.workplace_type) || (job.remote ? "Remote" : ""), employmentType: clean(job.employment_type) || (job.is_internship ? "Internship" : ""),
    department: clean(job.department), salary: clean(job.compensation_summary), description, postedAt: clean(job.posted_at) || null,
  };
}

export async function a16zBoard(): Promise<CrawlBatch> {
  const listings = a16zListings(await (await fetchSource(`${BOARD}/jobs`)).text());
  // Only the newest page is visible, so the posting ledger is left incomplete (no completePostingScan).
  const selected = selectPostingRows(listings, job => job.posted_at, job => job.external_id);
  const warnings: string[] = [];
  if (listings.length && selected.length === listings.length) warnings.push(`a16z 只能读取最新 ${listings.length} 条，今天的职位可能更多`);
  let missing = 0;
  // One failed job page (the board rate-limits with 503) skips that job only; it is retried next sync (null is not cached).
  const jobs = await mapDetails(selected, job => [job.external_id, job.posted_at, job.path], async job => {
    throwIfSyncCancelled();
    if (!job.path) return null;
    try {
      const description = a16zDescription(await (await fetchSource(BOARD + job.path)).text());
      return description.length >= 30 ? a16zRecord(job, description) : null;
    } catch (error) {
      throwIfSyncCancelled();
      void error;
      return null;
    }
  }, 2);
  const results = jobs.filter((job): job is JobRecord => { if (!job) missing++; return !!job; });
  if (missing) warnings.push(`a16z 有 ${missing} 条职位未取到完整 JD，已跳过，下次同步重试`);
  return Object.assign(results, { warnings });
}

export const adapter = defineAdapter({
  id: "a16z",
  resolvesUrl: true,
  match: url => url.hostname === "jobs.a16z.com",
  // The company comes from each posting, never from the source name.
  crawl: () => a16zBoard(),
});
