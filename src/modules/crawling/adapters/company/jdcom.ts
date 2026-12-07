import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan, ledger } from "@/modules/crawling/engine/posting-ledger";
import { publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { jd, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function jdcom(source: SourceRecord): Promise<JobRecord[]> {
  const selection = createPostingSelection(), jobs: JobRecord[] = [];
  for (let page = 1; page <= 200; page++) {
    const data = await fetchJson("https://zhaopin.jd.com/web/job/job_list", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ pageIndex: String(page), pageSize: "50", workCityJson: "[]", jobTypeJson: "[]", jobSearch: "", depTypeJson: "[]" }).toString() });
    const rows = requireRows(data, "京东");
    for (const row of rows) if (selection.accept(date(row.publishTime || row.formatPublishTime), row.requirementId || row.positionId || row.id)) {
      // The public JD expands inline on this page; use its real application target.
      const url = `https://zhaopin.jd.com/web/job/job_info_list/3?positionId=${encodeURIComponent(row.positionId || row.id)}&requirementId=${encodeURIComponent(row.requirementId || row.id)}`;
      jobs.push({ externalId: clean(row.requirementId || row.positionId || row.id), company: source.name, title: clean(row.positionNameOpen || row.positionName), canonicalUrl: url, applyUrl: url,
        location: clean(row.workCity), department: clean(row.positionDeptName || row.jobType), description: jd(row.workContent, row.qualification), postedAt: date(row.publishTime || row.formatPublishTime) });
    }
    if (!rows.length || rows.length < 50) { completePostingScan(); return ensureJd(jobs); }
    const dates = rows.map(r => date(r.publishTime || r.formatPublishTime));
    if (ledger.getStore() ? selection.stop(dates, true) : dates.every(value => !value)) return ensureJd(jobs);
  }
  throw new Error("京东招聘分页超过上限");
}

export const adapter = defineAdapter({
  id: "jdcom",
  crawl: source => jdcom(source),
});
