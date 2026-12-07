import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson, stripHtml } from "@/modules/crawling/engine/http";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { iso } from "@/modules/crawling/adapters/shared/dates";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function smartrecruiters(source: SourceRecord, account: string): Promise<JobRecord[]> {
  const base = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(account)}/postings`;
  const jobs: JobRecord[] = [];
  const selection = createPostingSelection();
  for (let offset = 0; offset < 10000; offset += 100) {
    const data = await fetchJson(`${base}?limit=100&offset=${offset}`);
    if (!Array.isArray(data.content)) throw new Error("SmartRecruiters 返回结构已变更");
    jobs.push(...await mapDetails<any, JobRecord>(data.content.filter((j: any) => selection.accept(iso(j.releasedDate), j.id)),
      j => [j.id, j.updatedOn, j.releasedDate, j.name, j.location], async j => {
      const d = await fetchJson(`${base}/${j.id}`);
      const url = d.postingUrl || `https://jobs.smartrecruiters.com/${account}/${j.id}`;
      const sections = Object.values(d.jobAd?.sections ?? {}) as any[];
      return { externalId: clean(j.id), company: source.name, title: clean(d.name), canonicalUrl: url, applyUrl: d.applyUrl || url,
        location: clean(d.location?.fullLocation || [d.location?.city, d.location?.country].filter(Boolean).join(", ")),
        department: clean(d.department?.label), employmentType: clean(d.typeOfEmployment?.label),
        workplaceType: d.location?.remote ? "Remote" : d.location?.hybrid ? "Hybrid" : "OnSite",
        description: stripHtml(sections.map(s => `${s.title ?? ""}\n${s.text ?? ""}`).join("\n")), postedAt: iso(d.releasedDate) };
    }));
    if (!data.content.length || offset + data.content.length >= Number(data.totalFound)) { completePostingScan(); return jobs; }
    if (selection.stop(data.content.map((j:any) => iso(j.releasedDate)))) return jobs;
  }
  throw new Error("SmartRecruiters 分页超过上限");
}

export const adapter = defineAdapter({
  id: "smartrecruiters",
  crawl: (source, ctx) => smartrecruiters(source, ctx.account),
});
