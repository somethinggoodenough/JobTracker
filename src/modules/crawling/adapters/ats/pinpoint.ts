import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { publicDate, requireRows } from "@/modules/crawling/engine/career-session";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { record, jd } from "@/modules/crawling/adapters/shared/career-page";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function pinpoint(source: SourceRecord): Promise<JobRecord[]> {
  const data = await fetchJson(new URL("/en/postings.json", source.url).href);
  const select = createPostingSelection();
  const selected = requireRows(data.data, "Pinpoint").filter(j => select.accept(publicDate(j.datePosted), j.id));
  completePostingScan();
  return selected.map(j => ({
    ...record(source, j.id, j.title, new URL(j.url || j.path, source.url).href,
      jd(j.description, j.key_responsibilities, j.skills_knowledge_expertise, j.benefits),
      [j.location?.city, j.location?.province, j.location?.name].filter(Boolean).join(" · ") || "未注明", publicDate(j.datePosted)),
    department: clean(j.job?.department?.name), employmentType: clean(j.employment_type_text), workplaceType: clean(j.workplace_type_text),
  }));
}

export const adapter = defineAdapter({
  id: "pinpoint",
  crawl: source => pinpoint(source),
});
