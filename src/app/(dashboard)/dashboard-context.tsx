"use client";

import { createContext, useContext } from "react";
import type { Source } from "@/modules/sources/ui/types";

export type Notice = string | { message: string; counts: number[] };

/** State the dashboard shell (header, sync, modals) shares with the page below it. */
export type Dashboard = {
  sources: Source[];
  /** Reload sources and tell the page to reload its data (bumps dataVersion). */
  refresh: () => Promise<void>;
  /** Increments whenever shared data changed (sync finished, sources edited…). */
  dataVersion: number;
  isSyncing: boolean;
  runActive: boolean;
  runStatus?: string;
  /** `allowPeak`: review now even during DeepSeek peak hours (confirmed by the user). */
  startSync: (reviewOnly: boolean, allowPeak?: boolean) => Promise<void>;
  notify: (notice: Notice) => void;
  openSourceManager: () => void;
  openApplication: (id: number) => void;
  /** Increments when an application changed; the tracker list reloads on it. */
  applicationRefresh: number;
  bumpApplicationRefresh: () => void;
};

export const DashboardContext = createContext<Dashboard | null>(null);

export function useDashboard() {
  const value = useContext(DashboardContext);
  if (!value) throw new Error("useDashboard must be used inside DashboardShell");
  return value;
}
