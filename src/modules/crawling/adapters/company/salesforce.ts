import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson, mapPool } from "@/modules/crawling/engine/http";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan, ledger } from "@/modules/crawling/engine/posting-ledger";
import { publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { currentCrawlFilters } from "@/modules/crawling/engine/filters";
import { syncDelay } from "@/shared/lib/cancellation";
import { names, jd, ensureJd } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function salesforce(source: SourceRecord): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [], selection = createPostingSelection(); let seen = 0;
  for (let page = 1; page <= 20; page++) {
    const data = await fetchJson(`https://a.sfdcstatic.com/digital/xsf/careers/prod/jobs_${page}.json`);
    const rows = requireRows(data.Report_Entry, "Salesforce"), total = Number(data.Total_Jobs);
    if (!Number.isFinite(total)) throw new Error("Salesforce 缺少总职位数");
    const selected = rows.filter(row => selection.accept(date(row.External_Job_Posting_Start_Date), row.Job_Requisition_Ref_ID)
      && (!currentCrawlFilters().rejectForeignLocations || !row.Countries?.length || row.Countries.some((c: string) => /United States|China|\bUSA?\b|中国|美国/i.test(c))));
    jobs.push(...await mapPool(selected, async row => {
      let description = row.Job_Description;
      if (!description) {
        await syncDelay(500);
        const link = new URL(row.External_Job_Posting_Site), site = "External_Career_Site";
        const path = link.pathname.slice(link.pathname.indexOf(`/${site}`) + site.length + 1);
        const detail = await fetchJson(`${link.origin}/wday/cxs/salesforce/${site}${path}`);
        description = detail.jobPostingInfo?.jobDescription;
      }
      return {
      externalId: clean(row.Job_Requisition_Ref_ID), company: source.name, title: clean(row.Job_Posting_Title),
      canonicalUrl: clean(row.External_Job_Posting_Site), applyUrl: clean(row.External_Job_Posting_Site),
      location: [clean(row.Job_Requisition_Primary_Location) || names(row.Locations, "name"), names(row.Countries, "name")].filter(Boolean).join(" · "), department: clean(row.Job_Family_Group), employmentType: [row.Time_Type, row.Employee_Type].filter(Boolean).join(" · "),
      description: jd(description), postedAt: date(row.External_Job_Posting_Start_Date) };
    }, 1));
    seen += rows.length;
    if (seen >= total) { completePostingScan(); return ensureJd(jobs); }
    if (ledger.getStore() && selection.stop(rows.map(row => date(row.External_Job_Posting_Start_Date)), true)) return ensureJd(jobs);
    if (!rows.length) throw new Error("Salesforce 分页提前为空，数据未取全");
  }
  throw new Error("Salesforce 分页超过上限");
}

export const adapter = defineAdapter({
  id: "salesforce",
  crawl: source => salesforce(source),
});
