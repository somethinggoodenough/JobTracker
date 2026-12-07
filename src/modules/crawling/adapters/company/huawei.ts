import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { requireRows } from "@/modules/crawling/engine/career-session";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { chinaDate, jd, record } from "@/modules/crawling/adapters/shared/career-page";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function huawei(source: SourceRecord): Promise<JobRecord[]> {
  const appId = "app_000000035886", base = "https://apigw-dgg-b0.huawei.com/api/apig/channelhw/recruitmentPosition/pub";
  const request = async (action: string, body: unknown) => {
    const data = await fetchJson(`${base}/${action}?X-HW-ID=${appId}`, { method: "POST", headers: {
      "content-type": "application/json", "X-HW-ID": appId, "x-jalor-tenantAlias": "hcm", "x-language": "zh_CN", "x-Referer": "https://career.huawei.com/cn", "x-alb-gray": "prod", referer: source.url, origin: "https://career.huawei.com",
    }, body: JSON.stringify(body) });
    if (data.status !== "SUCCESS") throw new Error(`华为接口错误：${clean(data.message || data.status)}`);
    return data.data;
  };
  const select = createPostingSelection(), jobs: JobRecord[] = [];
  for (let page = 1; page <= 200; page++) {
    const data = await request("getJobPage", { curPage: page, pageSize: 10, jobType: "CR", language: "zh_CN" });
    const rows = requireRows(data.result, "华为"), date = (j: any) => chinaDate(j.releaseDate);
    jobs.push(...await mapDetails<any, JobRecord>(rows.filter(j => select.accept(date(j), j.advertisementId)),
      j => [j.advertisementId, j.updateTime, j.releaseDate, j.jobName, j.workPlace], async j => {
      const intents = requireRows(await request("getPositionIntentionList", { jobId: j.jobId }), "华为岗位意向");
      const description = jd(...intents.map(d => [d.positionIntention, d.jobResponsibilities, d.jobDemand].filter(Boolean).join("\n")));
      return record(source, j.advertisementId, j.jobName, `https://career.huawei.com/cn/job-details?advertisementId=${j.advertisementId}`, description,
        clean(j.workPlace) || intents.map(d => clean(d.jobPlaceName)).filter(Boolean).join(" · ") || "未注明", date(j));
    }));
    if (!rows.length || page * 10 >= Number(data.pageVO?.totalRows)) { completePostingScan(); return jobs; }
    if ((select.stop(rows.map(date)) && rows.every(j => !date(j)))) return jobs;
  }
  throw new Error("华为分页超过上限");
}

export const adapter = defineAdapter({
  id: "huawei",
  match: url => url.hostname === "career.huawei.com",
  crawl: source => huawei(source),
});
