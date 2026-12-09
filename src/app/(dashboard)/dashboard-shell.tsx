"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Radar, RefreshCw, X } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import { relativeTime } from "@/shared/i18n/relative-time";
import { Drawer } from "@/shared/ui/drawer";
import { useApi } from "@/shared/ui/use-api";
import { ApplicationEditor } from "@/modules/applications/ui/application-tracker";
import type { Source } from "@/modules/sources/ui/types";
import { SyncProgressPanel, type SyncProgress } from "@/modules/sync/ui/sync-progress-panel";
import { Directory } from "./directory";
import { viewForPath } from "./nav";
import { DashboardContext, type Dashboard, type Notice } from "./dashboard-context";

/** Header, navigation, sync status, notices and the application editor shared by every page. */
export function DashboardShell({ children }: { children: ReactNode }) {
  const { locale, t, toggleLanguage } = useLanguage();
  const view = viewForPath(usePathname());
  const [dataVersion, setDataVersion] = useState(0);
  const [applicationId, setApplicationId] = useState<number | null>(null);
  const [applicationRefresh, setApplicationRefresh] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [cancelSending, setCancelSending] = useState(false);
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [progressError, setProgressError] = useState("");
  const [showProgress, setShowProgress] = useState(false);
  const [notice, setNotice] = useState<Notice>("");
  const runActive = progress?.run?.status === "running" || progress?.run?.status === "cancelling";
  const isSyncing = syncing || runActive;
  const isCancelling = cancelSending || progress?.run?.status === "cancelling";

  const sources = useApi<{ sources?: Source[] }>("/api/sources", dataVersion).data?.sources ?? [];
  const followUps = useApi<{ followUps?: unknown[] }>("/api/applications/follow-ups", applicationRefresh * 1000 + dataVersion).data?.followUps?.length ?? 0;

  /** Tell pages to reload their data (sync finished, sources edited…). */
  const refresh = useCallback(async () => { setDataVersion(version => version + 1); }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let wasRunning = false;
    let lastJobsRefresh = 0;
    async function poll() {
      let running = false;
      try {
        const response = await fetch("/api/sync/progress", { cache: "no-store" });
        const data = await response.json() as SyncProgress & { error?: string };
        if (!response.ok) throw new Error(data.error || "进度读取失败");
        if (cancelled) return;
        running = data.run?.status === "running" || data.run?.status === "cancelling";
        setProgress(data); setProgressError("");
        if ((wasRunning && !running) || (running && Date.now()-lastJobsRefresh > 15000)) { lastJobsRefresh = Date.now(); await refresh(); }
        wasRunning = running;
      } catch (error) {
        if (!cancelled) setProgressError(error instanceof Error ? error.message : "进度读取失败");
      }
      if (!cancelled) timer = setTimeout(poll, syncing || running ? 1000 : 10000);
    }
    poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [syncing, refresh]);

  const startSync = useCallback(async (reviewOnly: boolean, allowPeak = false) => {
    if (isSyncing) return;
    setSyncing(true); setNotice("");
    try {
      const response = await fetch(reviewOnly ? `/api/sync?reviewOnly=1${allowPeak ? "&allowPeak=1" : ""}` : "/api/sync", { method: "POST" });
      const data = await response.json() as { status?: string; jobsAdded?: number; jobsUpdated?: number; jobsDeleted?: number; jobsQueued?: number; error?: string };
      if (!response.ok || data.error) throw new Error(data.error || "同步失败");
      setNotice(data.status === "cancelled"
        ? { message: "同步已取消，已保存的数据保留：新增 {0}，更新 {1}", counts: [data.jobsAdded ?? 0, data.jobsUpdated ?? 0] }
        : { message: "同步完成：新增 {0}，更新 {1}，清理 {2}，待审核 {3}", counts: [data.jobsAdded ?? 0, data.jobsUpdated ?? 0, data.jobsDeleted ?? 0, data.jobsQueued ?? 0] });
      await refresh();
    } catch (e) { setNotice(e instanceof Error ? e.message : "同步失败"); }
    finally { setSyncing(false); }
  }, [isSyncing, refresh]);

  async function cancelSync() {
    const runId = progress?.run?.id;
    if (!runId || !runActive || isCancelling) return;
    setCancelSending(true); setNotice("");
    try {
      const response = await fetch("/api/sync/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ runId }) });
      const data = await response.json() as { status?: string; error?: string };
      if (!response.ok || data.error) throw new Error(data.error || "取消同步失败");
      setProgress(previous => previous?.run?.id === runId ? { ...previous, run: { ...previous.run, status: data.status || "cancelling" } } : previous);
      if (data.status !== "cancelling") setNotice(data.status === "cancelled" ? "同步已取消，已保存的数据保留" : "该同步任务已经结束");
    } catch (error) { setNotice(error instanceof Error ? error.message : "取消同步失败，请重试"); }
    finally { setCancelSending(false); }
  }

  const finished = progress?.sources.filter(row => ["success", "failed", "partial", "deferred", "rate_limited", "cancelled"].includes(row.stage)).length ?? 0;
  const total = progress?.run?.sources_total ?? 0;
  const percent = total ? Math.round(finished / total * 100) : 0;
  const lastRun = progress?.run?.finished_at ?? progress?.run?.started_at;

  const goToSources = () => { window.location.assign(new URL("/settings/sources", window.location.origin)); };
  const dashboard: Dashboard = {
    sources, refresh, dataVersion, isSyncing, runActive, runStatus: progress?.run?.status, startSync,
    notify: setNotice, openSourceManager: goToSources, openApplication: setApplicationId,
    applicationRefresh, bumpApplicationRefresh: () => setApplicationRefresh(n => n + 1),
  };

  return (
    <DashboardContext.Provider value={dashboard}>
    <div className="min-h-screen bg-radar-canvas text-radar-ink md:pl-[208px]">
      <Directory view={view} badges={{ applications: followUps }} />
      <header className="sticky top-0 z-30 border-b border-radar-line bg-radar-canvas/90 backdrop-blur-xl">
        <div className="mx-auto flex min-h-[64px] max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-5 lg:px-8">
          <div className="flex items-center gap-3 md:hidden">
            <div className="grid size-9 place-items-center rounded-xl bg-radar-blue text-white shadow-sm"><Radar size={19} /></div>
            <span className="font-semibold tracking-[-.02em]">{t("求职雷达")}</span>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setShowProgress(true)} aria-label={t("同步状态")}
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs ${isSyncing ? "border-radar-blue bg-radar-hover text-radar-strong" : "border-radar-line bg-white text-radar-muted"}`}>
              <RefreshCw size={14} className={isSyncing ? "animate-spin" : ""} />
              {isSyncing ? t("同步中 {0}%", percent) : lastRun ? t("上次同步 {0}", relativeTime(t, lastRun)) : t("尚未同步")}
              {progressError && <span className="size-2 rounded-full bg-amber-500" title={t("进度暂时无法刷新")} />}
            </button>
            {isSyncing
              ? <button onClick={cancelSync} disabled={!runActive || isCancelling} aria-label={isCancelling ? t("正在取消同步") : t("取消同步")} title={t("取消本次同步，保留已保存的职位")} className="flex items-center gap-1 rounded-xl border border-[#d9b9b0] px-3 py-2 text-sm text-[#984a3c] disabled:cursor-wait disabled:opacity-50"><X size={16} /><span className="hidden sm:inline">{isCancelling ? t("正在取消…") : t("取消同步")}</span></button>
              : <button onClick={() => startSync(false)} disabled={sources.length === 0} className="sync-button"><RefreshCw size={16} />{t("立即同步")}</button>}
            <button type="button" onClick={toggleLanguage} className="icon-button whitespace-nowrap" lang={locale === "zh-CN" ? "en" : "zh-CN"} title={locale === "zh-CN" ? "Switch to English" : "切换到中文"}>{locale === "zh-CN" ? "Lan: EN" : "语言：中文"}</button>
          </div>
        </div>
      </header>
      <Directory view={view} badges={{ applications: followUps }} mobile />

      <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-5 lg:px-8 lg:py-8">
        {notice && <div role="status" className="mb-4 flex items-center justify-between rounded-xl border border-radar-border bg-radar-soft px-4 py-3 text-sm text-radar-strong"><span>{typeof notice === "string" ? t(notice) : t(notice.message, ...notice.counts)}</span><button onClick={() => setNotice("")} aria-label={t("关闭提示")}><X size={15} /></button></div>}
        {children}
      </main>

      <Drawer open={showProgress} onClose={() => setShowProgress(false)} title={t("同步进度")}>
        {progress?.run ? <SyncProgressPanel progress={progress} syncing={isSyncing} error={progressError} /> : <p className="text-sm text-radar-muted">{t("还没有同步记录。")}</p>}
      </Drawer>
      {applicationId !== null && <ApplicationEditor key={applicationId} id={applicationId} onClose={() => setApplicationId(null)} onChanged={(removed) => { setApplicationRefresh(n => n+1); if (removed) setNotice("申请记录已移除"); refresh(); }} />}
    </div>
    </DashboardContext.Provider>
  );
}
