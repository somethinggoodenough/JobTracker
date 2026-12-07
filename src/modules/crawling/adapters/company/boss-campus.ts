import { completePostingScan, ID_SCAN_PAGES, ledger } from "@/modules/crawling/engine/posting-ledger";
import { clean, fetchJson } from "@/modules/crawling/engine/http";
import { requireRows } from "@/modules/crawling/engine/career-session";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { record, jd } from "@/modules/crawling/adapters/shared/career-page";
import { defineAdapter } from "@/modules/crawling/adapters/types";

export async function bossCampus(source: SourceRecord, account: string): Promise<JobRecord[]> {
  if (!account) throw new Error("BOSS 公司校招需要配置当前官方招聘页面编号");
  const select = createPostingSelection(), jobs: JobRecord[] = [];
  let previous = "";
  for (let page = 1; page <= (ledger.getStore() ? ID_SCAN_PAGES : 1); page++) {
    const data = await fetchJson("https://www.zhipin.com/wapi/zpxzats/geek/h5/volunteer/getJobList4Page", {
      method: "POST", headers: { "content-type": "application/json", origin: "https://www.zhipin.com", referer: source.url },
      body: JSON.stringify({ encryptPageId: account, encryptOrgId: "", showSelector: true, showJobList: true, page, pageSize: 50,
        advertSource: "99", jobCategoryList: [], cityList: [], labelIdList4And: [[], []], jobName: "", showOnline: true }),
    });
    if (data.code !== 0) throw new Error(`BOSS 公司校招接口错误：${clean(data.message || data.code)}`);
    const categories = Array.isArray(data.zpData?.jobLabelAllList) ? data.zpData.jobLabelAllList : [];
    const typeCategory = categories.find((c: any) => c.name === "招聘类型");
    const labels = new Map((typeCategory?.children ?? []).map((label: any) => [Number(label.id), clean(label.name)]));
    const rows = requireRows(data.zpData?.geekVolunteerVOS, "BOSS 公司校招");
    const signature = rows.map(row => clean(row.encryptJobId)).join("|");
    if (rows.length && signature === previous) break;
    previous = signature;
    for (const j of rows) {
      if (!select.accept(null, j.encryptJobId)) continue;
      if (!j.url) throw new Error("BOSS 公司职位缺少官方详情链接");
      const url = new URL(j.url, source.url).href;
      const type = (j.jobLabelIdList ?? []).filter((pair: any) => Array.isArray(pair) && Number(pair[0]) === Number(typeCategory?.id))
        .map((pair: any) => labels.get(Number(pair[1]))).filter(Boolean).join(" · ") || "校园招聘";
      jobs.push({ ...record(source, j.encryptJobId, j.jobName, url, jd(`招聘类别：${type}`, j.postDescription, j.degreeValue), clean(j.addressName)),
        company: clean(j.orgName) || "BOSS直聘", employmentType: type });
    }
    if (rows.length < 50 || data.zpData?.hasMore === false) { completePostingScan(); break; }
    if (select.stop(rows.map(() => null))) break;
  }
  return jobs;
}

export const adapter = defineAdapter({
  id: "boss_campus",
  crawl: (source, ctx) => bossCampus(source, ctx.account),
});
