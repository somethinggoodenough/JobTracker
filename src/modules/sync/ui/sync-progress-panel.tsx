"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import { workdayCooldownText } from "@/modules/sync/ui/workday-cooldown";

type SourceProgress = {
  source_id: number; name: string; url: string; stage: string; started_at: string | null;
  finished_at: string | null; updated_at: string; jobs_total: number; jobs_processed: number;
  metrics_json?: string | null;
  jobs_added: number; jobs_updated: number; jobs_ignored: number; jobs_queued: number; error: string | null;
};

export type SyncProgress = {
  run: { id: number; status: string; started_at: string; finished_at: string | null;
    sources_total: number; jobs_deleted: number } | null;
  sources: SourceProgress[];
};

export function SyncProgressPanel({ progress, syncing, error }: { progress: SyncProgress | null; syncing: boolean; error: string }) {
  const { t, locale } = useLanguage();
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!syncing) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [syncing]);
  const rows = progress?.sources ?? [];
  const active = rows.filter((row) => row.stage === "fetching" || row.stage === "saving" || row.stage === "classifying");
  const finished = rows.filter((row) => ["success", "failed", "partial", "deferred", "rate_limited"].includes(row.stage));
  const failed = rows.filter((row) => row.stage === "failed" || row.stage === "partial").length;
  const rateLimited = rows.filter((row) => row.stage === "rate_limited").length;
  const total = progress?.run?.sources_total ?? 0;
  const percent = total ? Math.round(finished.length / total * 100) : 0;
  const sum = (key: "jobs_total" | "jobs_added" | "jobs_updated" | "jobs_ignored") => rows.reduce((value, row) => value + row[key], 0);
  const elapsed = (start: string | null | undefined, end?: string | null) => {
    if (!start) return "—";
    const seconds = Math.max(0, Math.floor(((end ? Date.parse(end) : clock) - Date.parse(start)) / 1000));
    return seconds >= 60 ? t("{0}分{1}秒", Math.floor(seconds / 60), seconds % 60) : t("{0}秒", seconds);
  };
  const stages: Record<string, string> = { queued: t("等待中"), fetching: t("抓取职位列表 / 详情"), saving: t("去重并写入数据库"), classifying: t("预筛、缓存检查 / AI 审核"), deferred: t("今日额度用完，剩余候选已排队"), success: t("完成"), partial: t("部分完成"), failed: t("失败"), cancelled: t("已取消"), rate_limited: t("Workday 限流，已跳过") };
  function sourceRow(row: SourceProgress) {
    const slow = row.stage === "fetching" && row.started_at && clock - Date.parse(row.started_at) >= 120_000;
    const metrics = row.metrics_json ? JSON.parse(row.metrics_json) as import("@/modules/crawling").CrawlMetrics : null;
    const cooldown = metrics?.workdayCooldown;
    const seconds = (ms: number) => t("{0} 秒", (ms / 1000).toFixed(1));
    return <li key={row.source_id} className="border-t border-radar-line py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><a href={row.url} target="_blank" rel="noreferrer" className="font-medium underline-offset-4 hover:underline">{row.source_id <= 0 ? t(row.name) : row.name} ↗</a><span className={row.stage === "failed" ? "text-red-700" : "text-radar-muted"}>{stages[row.stage]} · {elapsed(row.started_at, row.finished_at)}</span></div>
      <p className="mt-1 text-xs text-radar-subtle">{row.stage === "saving" || row.stage === "classifying" ? t("已处理 {0} / {1} 条 · ", row.jobs_processed, row.jobs_total) : row.stage === "success" ? t("扫描 {0} 条 · ", row.jobs_total) : ""}{row.stage !== "queued" && row.stage !== "fetching" && t("新增 {0} · 更新 {1} · 跳过 {2} · 待审核 {3}", row.jobs_added, row.jobs_updated, row.jobs_ignored, row.jobs_queued ?? 0)}</p>
      {slow && <p className="mt-1 text-xs text-amber-800">{t("响应慢：抓取已用 {0}。", elapsed(row.started_at))}</p>}
      {cooldown && <p className="mt-1 break-words text-xs text-amber-800">{workdayCooldownText(t, locale, cooldown)}</p>}
      {metrics && row.source_id > 0 && <p className="mt-1 text-xs text-radar-subtle">{t("抓取")} {seconds(metrics.crawlMs)} {t("· 列表")} {metrics.listRequests} {t("次 /")} {seconds(metrics.listMs)} {t("· 详情")} {metrics.detailRequests} {t("次 /")} {seconds(metrics.detailMs)} {t("· 详情缓存")} {metrics.cacheHits}/{metrics.cacheHits + metrics.cacheMisses} {t("· 本地处理")} {seconds(metrics.dbMs)}{metrics.throttled ? t(" · 限流 {0} 次", metrics.throttled) : ""}{metrics.timeouts ? t(" · 超时 {0} 次", metrics.timeouts) : ""}</p>}
      {metrics && row.source_id === -1 && <p className="mt-1 text-xs text-radar-subtle">{t("模型请求累计 {0}，并发请求的时间分别计入。", seconds(metrics.aiMs))}</p>}
      {!!metrics?.localHeapPeakMb && row.source_id === -1 && <p className="mt-1 text-xs text-radar-subtle">{t("本轮本地进程堆内存峰值 {0} MiB（采样）", metrics.localHeapPeakMb.toFixed(1))}</p>}
      {!!metrics?.lastRequest && <p className="mt-1 break-all text-xs text-radar-subtle">{t("最后请求：{0} · 用时 {1}", metrics.lastRequest.address, elapsed(metrics.lastRequest.startedAt, metrics.lastRequest.finishedAt ?? row.finished_at))}</p>}
      {!!metrics?.maxResponseBytes && <p className="mt-1 text-xs text-radar-subtle">{t("最大响应 {0} MiB", (metrics.maxResponseBytes / 1048576).toFixed(2))}</p>}
      {metrics?.localHealth && <p className="mt-1 text-xs text-radar-subtle">{t("本地进程：{0} 个来源，堆 {1}/{2} MiB，事件循环 p99 延迟 {3} ms", metrics.localHealth.active, metrics.localHealth.heapUsedMb.toFixed(1), metrics.localHealth.heapLimitMb.toFixed(1), metrics.localHealth.eventLoopLagMs.toFixed(1))}</p>}
      {metrics?.postingScan && <p className="mt-1 text-xs text-radar-subtle">{t("已扫描 {0} 条（{1}），首次见到 {2} 个编号",
        metrics.postingScan.count, t(metrics.postingScan.complete ? "完整" : "截断"), metrics.postingScan.newIds)}</p>}
      {row.error && <p className={`mt-1 break-words text-xs ${row.stage === "success" ? "text-radar-subtle" : "text-red-700"}`}>{t(row.error)}</p>}
    </li>;
  }
  return <section className="mb-7 rounded-2xl border border-radar-border bg-white p-5 shadow-sm" aria-label={t("同步进度")}>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-semibold"><RefreshCw size={17} className={syncing ? "animate-spin" : ""} />{progress?.run?.status === "cancelled" ? t("同步已取消") : progress?.run?.status === "cancelling" ? t("正在取消同步…") : syncing ? t("正在同步招聘信息") : failed ? t("同步结束，部分来源失败") : rateLimited ? t("同步结束，部分来源限流") : t("最近一次同步已完成")}</h2><span className="text-sm tabular-nums text-radar-muted">{t("{0} / {1} 个来源 · {2}% · 耗时 {3}", finished.length, total, percent, elapsed(progress?.run?.started_at, progress?.run?.finished_at))}</span></div>
    {progress?.run?.status === "cancelled" && <p className="mt-3 text-sm text-radar-muted">{t("已停止抓取。已入库的职位保留，可点击“立即同步”重新开始。取消的来源不计入失败。")}</p>}
    {progress?.run?.status === "cancelling" && <p role="status" className="mt-3 text-sm text-radar-muted">{t("正在中止网络请求并保存当前进度，请稍候…")}</p>}
    <div className="my-4 h-2 overflow-hidden rounded-full bg-radar-tint" role="progressbar" aria-label={t("已完成来源比例")} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-radar-blue transition-all" style={{ width: `${percent}%` }} /></div>
    <p className="text-sm text-radar-muted" aria-live="polite">{t("已解析 {0} 条 · 新增 {1} · 更新 {2} · 跳过 {3} · 清理 {4} · 失败 {5}", sum("jobs_total"), sum("jobs_added"), sum("jobs_updated"), sum("jobs_ignored"), progress?.run?.jobs_deleted ?? 0, failed)}{rateLimited > 0 && t(" · 限流 {0}", rateLimited)}</p>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{t("进度暂时无法刷新：")}{error} {t("。正在重试，下方为最后一次读取结果。")}</p>}
    {syncing && !active.length && <p className="mt-3 text-sm text-radar-muted">{t("正在准备同步或汇总结果…")}</p>}
    {active.length > 0 && <ul className="mt-3">{active.map(sourceRow)}</ul>}
    {rows.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-sm text-radar-accent-ink">{t("查看全部来源（含等待、耗时和失败原因）")}</summary><ul className="mt-2 max-h-96 overflow-y-auto">{rows.map(sourceRow)}</ul></details>}
    <p className="mt-3 text-xs text-radar-subtle">{t("已知发布日期只抓纽约当天；未知日期每个来源取前若干条。先粗筛、去重和复用缓存；每日 AI 额度可自行设置，超额或 DeepSeek 高峰时段的候选排队。数量上限和保留天数在“抓取设置”中设置。")}</p>
  </section>;
}
