import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { requireRows } from "@/modules/crawling/engine/career-session";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { mapDetails } from "@/modules/crawling/engine/detail-cache";
import { chinaDate, record, jd } from "@/modules/crawling/adapters/shared/career-page";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function beisenPb(source: SourceRecord): Promise<JobRecord[]> {
  const su = new URL(source.url).pathname.match(/\/(SU[a-z0-9]+)/i)?.[1];
  if (!su) throw new Error("北森 pb 入口缺少组织编号");
  const school = source.url.includes("school"), select = createPostingSelection(), jobs: JobRecord[] = [];
  let seen = 0;
  const request = async (action: string, body: Record<string, string>) => {
    const url = new URL(`/wecruit/positionInfo/${action}/${su}?iSaJAx=isAjax&request_locale=zh_CN`, source.url);
    const data = await fetchJson(url.href, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body).toString() });
    if (String(data.state) !== "200") throw new Error(`北森 pb 接口错误：${clean(data.message || data.state)}`);
    return data.data;
  };
  for (let page = 1; page <= 200; page++) {
    const data = await request("listPosition", { isFrompb: "true", recruitType: school ? "1" : "2", pageSize: "50", currentPage: String(page) });
    const rows = requireRows(data.pageForm?.pageData, "北森 pb"), date = (j: any) => chinaDate(j.publishFirstDate);
    seen += rows.length;
    jobs.push(...await mapDetails<any, JobRecord>(rows.filter(j => select.accept(date(j), j.postId)),
      j => [j.postId, j.lastUpdateDate, j.publishFirstDate, j.postName, j.workPlaceStr], async j => {
      const d = await request("listPositionDetail", { postId: String(j.postId) });
      const url = new URL(`/${su}/pb/posDetail.html?postId=${j.postId}&postType=${school ? "school" : "society"}`, source.url).href;
      return record(source, j.postId, j.postName, url, jd(d.workContent, d.serviceCondition), clean(j.workPlaceStr) || "中国", date(j));
    }));
    // This list does not document posting-date ordering.
    if (!rows.length || seen >= Number(data.pageForm?.totalSize || data.positonNum)) { completePostingScan(); return jobs; }
    if ((select.stop(rows.map(date)) && rows.every(j => !date(j)))) return jobs;
  }
  throw new Error("北森 pb 分页超过上限");
}

export const adapter = defineAdapter({
  id: "beisen_pb",
  match: url => url.hostname === "hr.pcl.ac.cn" || url.hostname === "talents.zhejianglab.com",
  crawl: source => beisenPb(source),
});
