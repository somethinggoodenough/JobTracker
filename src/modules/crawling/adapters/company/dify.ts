import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { selectPostingRows } from "@/modules/crawling/engine/policy";
import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { publicDate as date, requireRows } from "@/modules/crawling/engine/career-session";
import { ensureJd, jd, content } from "@/modules/crawling/adapters/shared/job-fields";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function dify(source: SourceRecord): Promise<JobRecord[]> {
  const data = await fetchJson("https://qcnurokxgtyuimuixztr.supabase.co/functions/v1/public-jobs?lang=en");
  // CMS creation/update timestamps are not claimed as publication dates.
  const selected = selectPostingRows(requireRows(data.jobs, "Dify"), row => date(row.updated_at || row.created_at), row => row.id, () => "updated");
  completePostingScan();
  return ensureJd(selected.map(row => {
    const url = `https://join.dify.ai/apply.html?role=${encodeURIComponent(clean(row.title))}`;
    return { externalId: clean(row.id), company: source.name, title: clean(row.title), canonicalUrl: url, applyUrl: url,
      location: clean(row.location), employmentType: clean(row.employment_type), department: clean(row.department), workplaceType: clean(row.work_site),
      description: jd(row.employment_type, row.seniority, content(row.content), row.benefits), postedAt: date(row.updated_at || row.created_at), dateKind: "updated" };
  }));
}

export const adapter = defineAdapter({
  id: "dify",
  crawl: source => dify(source),
});
