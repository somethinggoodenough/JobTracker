import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean } from "@/modules/crawling/engine/http";
import { selectPostingRows } from "@/modules/crawling/engine/policy";
import { careerSession, jobPostingJson, publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { ensureJd, names, jd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function meta(source: SourceRecord): Promise<JobRecord[]> {
  const session = careerSession(), origin = "https://www.metacareers.com";
  const html = await (await session.fetch(`${origin}/jobsearch/`)).text();
  const lsd = html.match(/\["LSD",\[\],\{"token":"([^"]+)/)?.[1];
  if (!lsd) throw new Error("Meta 公开匿名会话初始化失败");
  const variables = { search_input: { q: null, divisions: [], offices: [], roles: [], leadership_levels: [], saved_jobs: [], saved_searches: [], sub_teams: [], teams: [], is_leadership: false, is_remote_only: false, sort_by_new: true, results_per_page: null }, viewasUserID: null, isLoggedIn: false };
  const response = await session.fetch(`${origin}/graphql`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-fb-lsd": lsd, origin, referer: `${origin}/jobsearch/` },
    body: new URLSearchParams({ av: "0", __user: "0", __a: "1", __comet_req: "31", lsd, doc_id: "40084319704492118", fb_api_caller_class: "RelayModern", fb_api_req_friendly_name: "CareersJobSearchResultsDataQuery", variables: JSON.stringify(variables) }).toString() });
  const data = JSON.parse((await response.text()).replace(/^for\s*\(;;\);/, ""));
  if (data.errors) throw new Error("Meta 公开职位查询失败，官网查询版本可能已变更");
  const rows = selectPostingRows(requireRows(data.data?.job_search_with_featured_jobs_v2?.all_jobs, "Meta"), () => null, row => row.id);
  return ensureJd(await mapDetails(rows, row => [row.id, null, row.title], async row => {
    const url = `${origin}/profile/job_details/${row.id}/`, d = jobPostingJson(await (await session.fetch(url)).text());
    return { externalId: clean(row.id), company: source.name, title: clean(d.title || row.title), canonicalUrl: url, applyUrl: url,
      location: names(row.locations, "name"), employmentType: clean(d.employmentType), department: names(row.teams, "name"),
      description: jd(d.description, d.responsibilities, d.qualifications), postedAt: date(d.datePosted) };
  }, 3));
}

export const adapter = defineAdapter({
  id: "meta",
  crawl: source => meta(source),
});
