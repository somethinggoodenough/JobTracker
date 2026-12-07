"use client";

// Connect module pages to the dashboard shell's shared state.
import { JobsPage } from "@/modules/jobs/ui/jobs-page";
import { ApplicationTracker } from "@/modules/applications/ui/application-tracker";
import { SourcesPage } from "@/modules/sources/ui/sources-page";
import { HistoryPanel } from "@/modules/sync/ui/history-panel";
import { useDashboard } from "./dashboard-context";

export function JobsView() {
  const d = useDashboard();
  return <JobsPage sourceCount={d.sources.length} dataVersion={d.dataVersion} isSyncing={d.isSyncing}
    onReview={() => d.startSync(true)} onSync={() => d.startSync(false)} onAddSource={d.openSourceManager}
    notify={d.notify} openApplication={d.openApplication} onApplicationAdded={d.bumpApplicationRefresh} />;
}

export function ApplicationsView() {
  const d = useDashboard();
  return <ApplicationTracker refreshKey={d.applicationRefresh} onOpen={d.openApplication} onFollowUpsChanged={d.bumpApplicationRefresh} />;
}

export function SourcesView() {
  const d = useDashboard();
  return <SourcesPage sources={d.sources} onChanged={d.refresh} />;
}

export function RunsView() {
  const d = useDashboard();
  return <HistoryPanel active={d.runActive} status={d.runStatus} />;
}
