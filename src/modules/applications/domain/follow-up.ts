import type { ApplicationStatus } from "./types";

const DAY = 86_400_000;

/** Days before an application asks for attention. */
export const FOLLOW_UP_DAYS = {
  /** Saved but not applied. */
  saved: 3,
  /** Applied, screening or OA with no status change. */
  waiting: 7,
  /** Interviewed with no news. */
  interview: 5,
  /** From this many days after applying, warn that it will soon count as ghosted (21). */
  nearGhost: 18,
  /** After this many days without any reply, stop nagging. */
  giveUp: 30,
} as const;

export type FollowUpReason = "not_applied" | "no_response" | "near_ghost" | "after_interview";

export type FollowUpInput = {
  status: ApplicationStatus;
  created_at: string;
  status_at: string;
  applied_at: string | null;
  follow_up_snoozed_until?: string | null;
};

export type FollowUp = { reason: FollowUpReason; /** Days since the moment the rule counts from. */ days: number };

const days = (from: string | null, now: number) => {
  const time = from ? Date.parse(from) : NaN;
  return Number.isFinite(time) ? Math.floor((now - time) / DAY) : null;
};

/** Why this application needs attention now, or null. Snoozed applications are quiet. */
export function followUpFor(application: FollowUpInput, now = new Date()): FollowUp | null {
  const time = now.getTime();
  const snoozed = application.follow_up_snoozed_until ? Date.parse(application.follow_up_snoozed_until) : NaN;
  if (Number.isFinite(snoozed) && snoozed > time) return null;
  const sinceStatus = days(application.status_at, time);
  if (sinceStatus === null) return null;
  switch (application.status) {
    case "saved": {
      const sinceSaved = days(application.created_at, time) ?? sinceStatus;
      return sinceSaved >= FOLLOW_UP_DAYS.saved ? { reason: "not_applied", days: sinceSaved } : null;
    }
    case "applied":
    case "screening":
    case "oa": {
      if (sinceStatus < FOLLOW_UP_DAYS.waiting) return null;
      const sinceApplied = days(application.applied_at, time) ?? sinceStatus;
      if (sinceApplied >= FOLLOW_UP_DAYS.giveUp) return null;
      const nearGhost = application.status === "applied" && sinceApplied >= FOLLOW_UP_DAYS.nearGhost;
      return { reason: nearGhost ? "near_ghost" : "no_response", days: nearGhost ? sinceApplied : sinceStatus };
    }
    case "interview":
      return sinceStatus >= FOLLOW_UP_DAYS.interview ? { reason: "after_interview", days: sinceStatus } : null;
    default:
      return null;
  }
}

/** Most urgent first: near-ghost, then the longest wait. */
export function byUrgency(a: FollowUp, b: FollowUp) {
  const rank = (item: FollowUp) => item.reason === "near_ghost" ? 0 : 1;
  return rank(a) - rank(b) || b.days - a.days;
}
