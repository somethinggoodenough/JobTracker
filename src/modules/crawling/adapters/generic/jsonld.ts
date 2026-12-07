import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, stripHtml, fetchSource } from "@/modules/crawling/engine/http";
import { companyFromUrl } from "@/modules/crawling/adapters/shared/board";
import { defineAdapter } from "@/modules/crawling/adapters/types";

function flattenJsonLd(value: any): any[] {
  if (Array.isArray(value)) return value.flatMap(flattenJsonLd);
  if (!value || typeof value !== "object") return [];
  return [value, ...flattenJsonLd(value["@graph"] ?? []), ...flattenJsonLd(value.itemListElement ?? []), ...flattenJsonLd(value.item ?? [])];
}

export function jsonLd(html: string, source: SourceRecord): JobRecord[] {
  const blocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const nodes = blocks.flatMap((match) => { try { return flattenJsonLd(JSON.parse(match[1])); } catch { return []; } });
  return nodes.filter((node) => node["@type"] === "JobPosting" || (Array.isArray(node["@type"]) && node["@type"].includes("JobPosting"))).map((job) => {
    const address = job.jobLocation?.address ?? job.jobLocation?.[0]?.address;
    const location = typeof address === "string" ? address :
      [address?.addressLocality, address?.addressRegion, address?.addressCountry].filter(Boolean).join(", ");
    const salary = job.baseSalary?.value;
    return {
      externalId: clean(job.identifier?.value || job.identifier || job.url || job.title),
      company: clean(job.hiringOrganization?.name) || source.name || companyFromUrl(source.url),
      title: clean(job.title), canonicalUrl: clean(job.url || source.url), applyUrl: clean(job.url || source.url),
      location: clean(location || job.jobLocationType) || "未注明", workplaceType: clean(job.jobLocationType),
      employmentType: Array.isArray(job.employmentType) ? job.employmentType.join(" · ") : clean(job.employmentType),
      department: clean(job.industry || job.occupationalCategory),
      salary: salary ? clean(`${salary.minValue ?? ""}-${salary.maxValue ?? ""} ${job.baseSalary?.currency ?? ""} / ${salary.unitText ?? ""}`) : "",
      description: stripHtml(job.description), postedAt: clean(job.datePosted) || null,
    };
  });
}

export const adapter = defineAdapter({
  id: "jsonld",
  resolvesUrl: true,
  crawl: async (source, ctx) => jsonLd(await (await fetchSource(ctx.fetchUrl)).text(), source),
});
