import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson, stripHtml } from "@/modules/crawling/engine/http";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { companyProfile } from "@/modules/catalog/company-profile";
import { iso } from "@/modules/crawling/adapters/shared/dates";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function oracle(source: SourceRecord, origin: string): Promise<JobRecord[]> {
  const base = `${origin}/hcmRestApi/resources/latest`;
  const jobs: JobRecord[] = [];
  const selection = createPostingSelection();
  for (let offset = 0; offset < 10000; offset += 100) {
    const url = new URL(`${base}/recruitingCEJobRequisitions`);
    const profile = companyProfile(source);
    const site = profile && "site" in profile ? String(profile.site) : source.name === "Dell" ? "CX_1001" : "CX_1";
    url.search = new URLSearchParams({ onlyData: "true", expand: "requisitionList", finder: `findReqs;siteNumber=${site},limit=100,offset=${offset},sortBy=POSTING_DATES_DESC` }).toString();
    const data = (await fetchJson(url.toString())).items?.[0];
    if (!Array.isArray(data?.requisitionList)) throw new Error("Oracle 返回结构已变更");
    jobs.push(...await mapDetails<any, JobRecord>(data.requisitionList.filter((j: any) => selection.accept(iso(j.PostedDate), j.Id)),
      j => [j.Id, j.LastUpdateDate, j.PostedDate, j.Title, j.PrimaryLocation], async j => {
      const url = new URL(`${base}/recruitingCEJobRequisitionDetails`);
      url.search = new URLSearchParams({ onlyData: "true", finder: `ById;Id=${j.Id}` }).toString();
      const d = (await fetchJson(url.toString())).items?.[0];
      if (!d?.ExternalDescriptionStr) throw new Error(`Oracle 职位详情缺失：${j.Id}`);
      const board = new URL(source.url);
      board.pathname = board.pathname.replace(/\/sites\/([^/]+).*$/, `/sites/$1/job/${j.Id}`);
      board.search = ""; board.hash = "";
      const canonical = board.href;
      return { externalId: clean(j.Id), company: source.name, title: clean(d.Title), canonicalUrl: canonical, applyUrl: canonical,
        location: clean(d.PrimaryLocation), employmentType: clean(d.JobSchedule), department: clean(d.Category || d.JobFunction),
        workplaceType: clean(d.WorkplaceType), description: stripHtml([d.ExternalDescriptionStr, d.ExternalResponsibilitiesStr, d.ExternalQualificationsStr].filter(Boolean).join("\n")), postedAt: iso(d.ExternalPostedStartDate) };
    }));
    if (!data.requisitionList.length || offset + data.requisitionList.length >= Number(data.TotalJobsCount)) { completePostingScan(); return jobs; }
    if (selection.stop(data.requisitionList.map((j:any) => iso(j.PostedDate)))) return jobs;
  }
  throw new Error("Oracle 分页超过上限");
}

export const adapter = defineAdapter({
  id: "oracle",
  crawl: (source, ctx) => oracle(source, ctx.account),
});
