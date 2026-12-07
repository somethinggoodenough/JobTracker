import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan, ledger } from "@/modules/crawling/engine/posting-ledger";
import { publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { jsonPost, names, jd, content, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function beisen(source: SourceRecord): Promise<JobRecord[]> {
  const origin = new URL(source.url).origin, selection = createPostingSelection(), jobs: JobRecord[] = [];
  for (let page = 0; page < 150; page++) {
    const data = await fetchJson(`${origin}/api/Jobad/GetJobAdPageList`, jsonPost({ PageIndex: page, PageSize: 100, KeyWords: "", SpecialType: 0, PortalId: "", DisplayFields: ["Category", "Kind", "LocId", "LocNames", "PostDate", "ClassificationOne", "Duty", "Require", "JobAdId"] }));
    if (data.Code !== 200) throw new Error(`北森招聘接口错误：${clean(data.Message || data.Code)}`);
    const rows = requireRows(data.Data, "北森招聘");
    for (const row of rows) if (selection.accept(date(row.PostDateInt || row.PostDate), row.JobAdId || row.Id)) {
      const url = `${origin}/jobdetail/${encodeURIComponent(row.JobAdId)}`;
      jobs.push({ externalId: clean(row.JobAdId || row.Id), company: source.name, title: clean(row.JobAdName), canonicalUrl: url, applyUrl: url,
        location: names(row.LocNames, "name", "Name"), department: clean(row.ClassificationOne), employmentType: clean(row.Kind),
        description: jd(row.Category, row.Kind, content(row.Duty, row.Require)), postedAt: date(row.PostDateInt || row.PostDate) });
    }
    if (!rows.length || (page + 1) * 100 >= Number(data.Count) || rows.length < 100) { completePostingScan(); return ensureJd(jobs); }
    if (ledger.getStore() && selection.stop(rows.map(row => date(row.PostDateInt || row.PostDate)), true)) return ensureJd(jobs);
  }
  throw new Error("北森招聘分页超过上限");
}

export const adapter = defineAdapter({
  id: "beisen",
  match: url => url.hostname.endsWith(".zhiye.com"),
  crawl: source => beisen(source),
});
