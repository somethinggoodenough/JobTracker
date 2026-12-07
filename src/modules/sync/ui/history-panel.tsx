"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "@/shared/i18n/language-provider";
import { Pages, PaginationControls } from "@/shared/ui/pagination-controls";

export function HistoryPanel({ active, status }: { active: boolean; status?: string }) {
  const { locale, t } = useLanguage();
  type HistoryRun = { id: number; status: string; started_at: string; finished_at?: string; sources_total: number; sources_succeeded: number; jobs_seen: number; jobs_added: number; jobs_updated: number; jobs_deleted: number; error_summary?: string };
  const [runs,setRuns]=useState<HistoryRun[]>([]),[page,setPage]=useState(1),[error,setError]=useState("");
  const [pages,setPages]=useState<Pages>({page:1,pageSize:20,total:0,totalPages:1});
  useEffect(()=>{
    let ignore=false, inFlight=false;
    const read=async()=>{if(inFlight)return;inFlight=true;try{const r=await fetch(`/api/sync/runs?page=${page}`,{cache:"no-store"});const d=await r.json() as {runs:HistoryRun[];pagination:Pages;error?:string};if(!r.ok)throw new Error(d.error);if(!ignore){setRuns(d.runs);setPages(d.pagination);setError("");}}catch(e){if(!ignore)setError(e instanceof Error?e.message:"读取失败");}finally{inFlight=false;}};
    read(); const timer=active?setInterval(read,5000):undefined;
    return()=>{ignore=true;clearInterval(timer);};
  },[page,active,status]);
  const labels:Record<string,string>={running:t("同步中"),cancelling:t("正在取消"),cancelled:t("已取消"),success:t("成功"),partial:t("部分完成"),failed:t("失败")};
  return <section><p className="eyebrow">Sync history</p><h1 className="mt-2 text-3xl font-semibold">{t("同步记录")}</h1><p className="my-4 text-sm text-radar-muted">{t("查看每轮抓取结果、耗时和错误。")}{active&&t("同步中自动刷新。")}</p>{error&&<p role="alert" className="mb-4 text-red-700">{t(error)}</p>}
    <div className="overflow-x-auto rounded-2xl border border-radar-line bg-white"><table className="w-full text-left text-sm"><thead className="bg-radar-tint text-radar-muted"><tr>{[t("任务 / 开始时间"),t("状态"),t("来源"),t("新增 / 更新"),t("清理"),t("耗时 / 详情")].map(h=><th key={h} className="whitespace-nowrap px-4 py-3 font-medium">{h}</th>)}</tr></thead><tbody>{runs.map(run=><tr key={run.id} className="border-t border-radar-line"><td className="px-4 py-4"><strong>#{run.id}</strong><p className="mt-1 whitespace-nowrap text-xs text-radar-subtle">{new Date(run.started_at).toLocaleString(locale,{timeZone:"America/New_York"})}</p></td><td className="px-4 py-4">{labels[run.status]||run.status}</td><td className="px-4 py-4">{run.sources_succeeded}/{run.sources_total}</td><td className="px-4 py-4">{run.jobs_added} / {run.jobs_updated}</td><td className="px-4 py-4">{run.jobs_deleted}</td><td className="max-w-sm px-4 py-4">{run.finished_at?t("{0} 秒", Math.max(0,Math.round((Date.parse(run.finished_at)-Date.parse(run.started_at))/1000))):t("进行中")}{run.error_summary&&<details className="mt-1 text-xs text-red-700"><summary className="cursor-pointer">{t("查看错误")}</summary><p className="mt-2 whitespace-pre-wrap break-words">{run.error_summary}</p></details>}</td></tr>)}</tbody></table>{!runs.length&&!error&&<p className="p-8 text-center text-radar-subtle">{t("暂无同步记录")}</p>}</div><PaginationControls pages={pages} onChange={setPage}/><p className="text-xs text-radar-subtle">{t("开始时间统一显示为纽约时间。")}</p></section>;
}
