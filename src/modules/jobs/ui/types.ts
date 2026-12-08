import { type JobAnalysis } from "@/modules/screening/domain/classification";
import type { Freshness, FreshnessReason } from "@/modules/crawling";
import type { ResumeMatch } from "@/modules/screening/domain/match";

export type Job = {
  id: number; application_id?: number | null; company: string; title: string; location: string; workplace_type?: string;
  employment_type?: string; department?: string; salary?: string; description: string;
  posted_at: string; first_seen_at: string; apply_url: string; canonical_url: string; source_name: string;
  classification: JobAnalysis | null;
  publication_verified: number;
  freshness?: Freshness; appeared_after?: string | null; freshness_reason?: FreshnessReason | null;
  seen_at?: string | null; hidden_at?: string | null; hidden_reason?: string | null;
  /** Best resume by skill coverage; null when the JD lists no skills or no resume has tags. */
  match?: ResumeMatch | null;
};

export type Stats = { total: number; companies: number; new_today: number };

export type Run = { status: string; started_at: string; jobs_added: number; jobs_deleted: number } | null;
