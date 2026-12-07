export type SyncSummary = {
  runId: number;
  status: "success" | "partial" | "failed" | "cancelled";
  sourcesTotal: number;
  sourcesSucceeded: number;
  jobsSeen: number;
  jobsAdded: number;
  jobsUpdated: number;
  jobsDeleted: number;
  jobsQueued: number;
  errors: string[];
};
