"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Radar, RefreshCw, Settings2, X } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import { ApplicationEditor } from "@/modules/applications/ui/application-tracker";
import { SourceManager } from "@/modules/sources/ui/source-manager";
import type { Source } from "@/modules/sources/ui/types";
import { SyncProgressPanel, type SyncProgress } from "@/modules/sync/ui/sync-progress-panel";
import { Directory } from "./directory";
import { viewForPath } from "./nav";
import { DashboardContext, type Dashboard, type Notice } from "./dashboard-context";

/** Header, navigation, sync progress, notices and the source/application modals shared by every page. */
export function DashboardShell({ children }: { children: ReactNode }) {
  const { locale, t, toggleLanguage } = useLanguage();
  const view = viewForPath(usePathname());
  const [sources, setSources] = useState<Source[]>([]);
  const [dataVersion, setDataVersion] = useState(0);
  const [applicationId, setApplicationId] = useState<number | null>(null);
  const [applicationRefresh, setApplicationRefresh] = useState(0);
  const [showSources, setShowSources] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [cancelSending, setCancelSending] = useState(false);
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [progressError, setProgressError] = useState("");
  const runActive = progress?.run?.status === "running" || progress?.run?.status === "cancelling";
  const isSyncing = syncing || runActive;
  const isCancelling = cancelSending || progress?.run?.status === "cancelling";
  const [notice, setNotice] = useState<Notice>("");
  const [followUps, setFollowUps] = useState(0);
  // Badge on "申请": how many applications need a follow-up.
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/applications/follow-ups", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() as Promise<{ followUps?: unknown[] }> : { followUps: [] })
      .then(data => setFollowUps(data.followUps?.length ?? 0)).catch(() => {});
    return () => controller.abort();
  }, [applicationRefresh, dataVersion]);

  const loadSources = useCallback(async () => {
    const response = await fetch("/api/sources");
    const data = await response.json() as { sources?: Source[]; error?: string };
    setSources(data.sources ?? []);
  }, []);
  const refresh = useCallback(async () => {
    setDataVersion(version => version + 1);
    await loadSources();
  }, [loadSources]);
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;

  useEffect(() => { loadSources().catch((e) => setNotice(e.message)); }, [loadSources]);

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

  async function startSync(reviewOnly: boolean) {
    if (isSyncing) return;
    setSyncing(true); setNotice("");
    try {
      const response = await fetch(reviewOnly ? "/api/sync?reviewOnly=1" : "/api/sync", { method: "POST" });
      const data = await response.json() as { status?: string; jobsAdded?: number; jobsUpdated?: number; jobsDeleted?: number; jobsQueued?: number; error?: string };
      if (!response.ok || data.error) throw new Error(data.error || "同步失败");
      setNotice(data.status === "cancelled"
        ? { message: "同步已取消，已保存的数据保留：新增 {0}，更新 {1}", counts: [data.jobsAdded ?? 0, data.jobsUpdated ?? 0] }
        : { message: "同步完成：新增 {0}，更新 {1}，清理 {2}，待审核 {3}", counts: [data.jobsAdded ?? 0, data.jobsUpdated ?? 0, data.jobsDeleted ?? 0, data.jobsQueued ?? 0] });
      await latestRefresh.current();
    } catch (e) { setNotice(e instanceof Error ? e.message : "同步失败"); }
    finally { setSyncing(false); }
  }
  const syncNow = () => startSync(false);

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

  const dashboard: Dashboard = {
    sources, refresh, dataVersion, isSyncing, runActive, runStatus: progress?.run?.status, startSync,
    notify: setNotice, openSourceManager: () => setShowSources(true), openApplication: setApplicationId,
    applicationRefresh, bumpApplicationRefresh: () => setApplicationRefresh(n => n + 1),
  };

  return (
    <DashboardContext.Provider value={dashboard}>
    <div className="min-h-screen bg-radar-canvas text-radar-ink md:pl-[208px]">
      <Directory view={view} badges={{ applications: followUps }} />
      <header className="sticky top-0 z-30 border-b border-radar-line bg-radar-canvas/90 backdrop-blur-xl">
        <div className="mx-auto flex min-h-[72px] max-w-[1500px] flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-radar-blue text-white shadow-sm"><Radar size={21} /></div>
            <div><div className="flex items-center gap-2"><span className="font-semibold tracking-[-.02em]">{t("求职雷达")}</span><span className="hidden rounded-full bg-radar-hover px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-radar-strong sm:inline">Live</span></div><p className="text-xs text-radar-subtle">{t("7 天职位情报中心")}</p></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={toggleLanguage} className="icon-button whitespace-nowrap" lang={locale === "zh-CN" ? "en" : "zh-CN"} title={locale === "zh-CN" ? "Switch to English" : "切换到中文"}>{locale === "zh-CN" ? "Lan: EN" : "语言：中文"}</button>
            <button onClick={() => setShowSources(true)} className="icon-button" aria-label={t("管理来源")}><Settings2 size={17} /><span className="hidden sm:inline">{t("来源")}</span></button>
            <button onClick={syncNow} disabled={isSyncing || sources.length === 0} className="sync-button"><RefreshCw size={16} className={isSyncing ? "animate-spin" : ""} />{isSyncing ? t("同步中") : t("立即同步")}</button>
            {isSyncing && <button onClick={cancelSync} disabled={!runActive || isCancelling} aria-label={isCancelling ? t("正在取消同步") : t("取消同步")} title={t("取消本次同步，保留已保存的职位")} className="flex items-center gap-1 rounded-xl border border-[#d9b9b0] px-3 py-2 text-sm text-[#984a3c] disabled:cursor-wait disabled:opacity-50"><X size={16} /><span className="hidden sm:inline">{isCancelling ? t("正在取消…") : t("取消同步")}</span></button>}
          </div>
        </div>
      </header>
      <Directory view={view} badges={{ applications: followUps }} mobile />

      <main className="mx-auto max-w-[1500px] px-5 py-7 lg:px-8 lg:py-10">
        {(!!progress?.sources.length || isSyncing) && <SyncProgressPanel progress={progress} syncing={isSyncing} error={progressError} />}
        {notice && <div role="status" className="mb-4 flex items-center justify-between rounded-xl border border-radar-border bg-radar-soft px-4 py-3 text-sm text-radar-strong"><span>{typeof notice === "string" ? t(notice) : t(notice.message, ...notice.counts)}</span><button onClick={() => setNotice("")} aria-label={t("关闭提示")}><X size={15} /></button></div>}
        {children}
      </main>

      {applicationId !== null && <ApplicationEditor key={applicationId} id={applicationId} onClose={() => setApplicationId(null)} onChanged={(removed) => { setApplicationRefresh(n => n+1); if (removed) setNotice("申请记录已移除"); latestRefresh.current().catch(e => setNotice(e.message)); }} />}
      {showSources && <SourceManager sources={sources} onClose={() => setShowSources(false)} onChanged={refresh} onSync={syncNow} />}
    </div>
    </DashboardContext.Provider>
  );
}
