import { throwIfSyncCancelled } from "@/shared/lib/cancellation";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { clean, fetchSource, mapPool, stripHtml } from "@/modules/crawling/engine/http";
import { createPostingSelection, isCrawlCandidate } from "@/modules/crawling/engine/policy";
import { iso } from "@/modules/crawling/adapters/shared/dates";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export function parseApple(html: string): any {
  const block = html.match(/window\.__staticRouterHydrationData\s*=\s*JSON\.parse\(("(?:\\.|[^"\\])*")\)/);
  if (!block) throw new Error("Apple 页面结构已变更，缺少公开职位数据");
  return JSON.parse(JSON.parse(block[1])).loaderData;
}

export async function apple(source: SourceRecord): Promise<JobRecord[]> {
  const results: JobRecord[] = [];
  const selection = createPostingSelection();
  const warnings: string[] = []; let validPages = 0;
  for (const country of ["united-states-USA", "china-mainland-CHN"]) { try {
  for (let page = 1; page <= 400; page++) {
    const data = parseApple(await (await fetchSource(`https://jobs.apple.com/en-us/search?location=${country}&sort=newest&page=${page}`)).text()).search;
    if (!Array.isArray(data?.searchResults)) throw new Error("Apple 搜索结果字段已变更");
    validPages++;
    const rows = data.searchResults;
    const errors: string[] = [];
    const jobs = await mapPool<any, JobRecord | null>(rows.filter((j: any) => selection.accept(iso(j.postDateInGMT || j.postingDate), j.id)), async j => { try {
      const url = `https://jobs.apple.com/en-us/details/${encodeURIComponent(j.positionId)}/${encodeURIComponent(j.transformedPostingTitle)}`;
      const d = parseApple(await (await fetchSource(url)).text()).jobDetails?.jobsData;
      if (!d?.description) throw new Error(`Apple 职位详情缺失：${j.positionId}`);
      // Evergreen retail roles expose a request-time timestamp; prefer the actual location posting date.
      const dates = Object.values(d.postingPostLocationData?.en_US ?? {}).map((v: any) => v.postingDate).filter(Boolean).sort();
      const date = iso(dates[0] || d.postDateInGMT || j.postingDate);
      if (!isCrawlCandidate(date)) return null;
      return { externalId: clean(j.id || d.reqId), company: source.name, title: clean(d.postingTitle), canonicalUrl: url, applyUrl: url,
        location: d.locations?.map((l: any) => [l.name, l.stateProvince, l.countryName].filter(Boolean).join(", ")).join(" · ") || "未注明", department: d.teamNames?.join(" · "),
        workplaceType: d.homeOffice ? "Remote" : "OnSite", description: stripHtml([d.jobSummary, d.description, d.minimumQualifications, d.preferredQualifications, d.payAndBenefits].filter(Boolean).join("\n\n")), postedAt: date };
    } catch (error) { throwIfSyncCancelled(); errors.push(error instanceof Error ? error.message : "Apple 详情失败"); return null; } });
    results.push(...jobs.filter((j): j is JobRecord => j !== null));
    if (errors.length) { warnings.push(`${country} 部分详情未完成（${errors.length} 条）：${errors[0]}`); break; }
    if (!rows.length || page * rows.length >= data.totalRecords || selection.stop(rows.map((j:any) => iso(j.postDateInGMT || j.postingDate)))) break;
    if (page === 400) warnings.push(`${country} 超过 400 页，本次部分完成`);
  }
  } catch (error) { throwIfSyncCancelled(); warnings.push(`${country}：${error instanceof Error ? error.message : "读取失败"}`); } }
  if (!validPages || !results.length && warnings.length) throw new Error(warnings.join("；"));
  return warnings.length ? Object.assign(results, { warnings }) : results;
}

export const adapter = defineAdapter({
  id: "apple",
  crawl: source => apple(source),
});
