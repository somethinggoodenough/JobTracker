"use client";

// Connect module pages to the dashboard shell's shared state.
import { JobsPage } from "@/modules/jobs/ui/jobs-page";
import type { JobFilters } from "@/modules/jobs/ui/filters";
import { ApplicationTracker } from "@/modules/applications/ui/application-tracker";
import AiFilterPanel from "@/modules/screening/ui/ai-filter-panel";
import SearchProfileSettings from "@/modules/screening/ui/search-profile-settings";
import { SourcesPage } from "@/modules/sources/ui/sources-page";
import { HistoryPanel } from "@/modules/sync/ui/history-panel";
import { useDashboard } from "./dashboard-context";

export function JobsView({ initialFilters, initialJobId }: { initialFilters: JobFilters; initialJobId: number | null }) {
  const d = useDashboard();
  return <JobsPage initialFilters={initialFilters} initialJobId={initialJobId} sourceCount={d.sources.length} dataVersion={d.dataVersion}
    onSync={() => d.startSync(false)} onAddSource={d.openSourceManager}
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

export function ScreeningView() {
  const d = useDashboard();
  return <AiFilterPanel active={d.isSyncing} onReview={() => d.startSync(true)} />;
}

export function RunsView() {
  const d = useDashboard();
  return <HistoryPanel active={d.runActive} status={d.runStatus} />;
}

export function ProfileView() {
  const d = useDashboard();
  return <SearchProfileSettings syncing={d.isSyncing} />;
}
