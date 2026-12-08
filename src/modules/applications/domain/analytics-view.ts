import type { AnalyticsItem, AnalyticsOutcome } from "../server/analytics";
import { careerLevels, jobCategories } from "@/modules/screening/domain/classification";

export const OUTCOME_STYLE = {
  offer: { label: "Offer", color: "#154778", outline: "none" },
  interview: { label: "面试", color: "#277bbd", outline: "none" },
  oa: { label: "笔试 / OA", color: "#4f9ad6", outline: "none" },
  screening: { label: "筛选", color: "#83bce9", outline: "none" },
  rejected: { label: "被拒", color: "#c9733e", outline: "none" },
  ghosted: { label: "没回音", color: "#b8bdb4", outline: "none" },
  waiting: { label: "等待中", color: "#9aa096", outline: "dashed" },
  withdrawn: { label: "已撤回", color: "#cbd0c7", outline: "solid" },
} as const satisfies Record<AnalyticsOutcome, { label: string; color: string; outline: string }>;

export const OUTCOMES = Object.keys(OUTCOME_STYLE) as AnalyticsOutcome[];
const responseOutcomes = new Set<AnalyticsOutcome>(["offer", "interview", "oa", "screening", "rejected"]);
const DAY = 86_400_000;
const nyDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

export const DIMENSIONS = {
  resume: "简历版本", lag: "投递时效", level: "职级", visa: "签证担保", role: "岗位方向", country: "国家",
} as const;
export type Dimension = keyof typeof DIMENSIONS;
export type LinkedFilter = { kind: "skill"; skill: string } | { kind: "group"; dimension: Dimension; key: string }
  | { kind: "application"; id: number } | { kind: "stage"; stage: PipelineStage } | { kind: "match"; group: MatchGroup }
  | { kind: "cohort"; week: string };

export function responseCounts(items: readonly AnalyticsItem[]) {
  let replied = 0, mature = 0;
  for (const item of items) {
    if (responseOutcomes.has(item.outcome)) replied++;
    if (item.outcome !== "withdrawn" && item.outcome !== "waiting") mature++;
  }
  return { replied, mature };
}

export function kpis(items: readonly AnalyticsItem[]) {
  const { replied, mature } = responseCounts(items);
  const firstResponses = items.flatMap(item => item.firstResponseDays === null ? [] : [item.firstResponseDays]).sort((a, b) => a - b);
  const mid = Math.floor(firstResponses.length / 2);
  const medianResponse = !firstResponses.length ? null : firstResponses.length % 2 ? firstResponses[mid] : (firstResponses[mid - 1] + firstResponses[mid]) / 2;
  return {
    submitted: items.length, replied, mature, responseRate: mature ? replied / mature : null,
    waiting: items.filter(item => item.outcome === "waiting").length,
    withdrawn: items.filter(item => item.outcome === "withdrawn").length,
    interviewed: items.filter(item => item.outcome === "interview" || item.outcome === "offer").length,
    medianResponse,
  };
}

function monday(date: Date) {
  const parts = nyDate.formatToParts(date);
  const part = (name: Intl.DateTimeFormatPartTypes) => Number(parts.find(p => p.type === name)?.value);
  const day = new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
  return day.getTime() - (day.getUTCDay() + 6) % 7 * DAY;
}

export function timeRange(items: readonly AnalyticsItem[], range: "all" | "30" | "90", now: Date) {
  if (range === "all") return items;
  const cutoff = now.getTime() - Number(range) * DAY;
  return items.filter(item => Date.parse(item.appliedAt) >= cutoff && Date.parse(item.appliedAt) <= now.getTime());
}

export function weekly(items: readonly AnalyticsItem[], now = new Date()) {
  const last = monday(now);
  const weeks = Array.from({ length: 12 }, (_, index) => ({
    time: last - (11 - index) * 7 * DAY,
    items: [] as AnalyticsItem[],
  }));
  const start = weeks[0].time;
  for (const item of items) {
    const index = Math.floor((monday(new Date(item.appliedAt)) - start) / (7 * DAY));
    weeks[index]?.items.push(item);
  }
  return weeks.map(week => ({ week: new Date(week.time).toISOString().slice(0, 10), items: week.items, counts: outcomeCounts(week.items) }));
}

export function outcomeCounts(items: readonly AnalyticsItem[]) {
  const counts = Object.fromEntries(OUTCOMES.map(outcome => [outcome, 0])) as Record<AnalyticsOutcome, number>;
  for (const item of items) counts[item.outcome]++;
  return counts;
}

export function skillGaps(items: readonly AnalyticsItem[], limit = 15) {
  const groups = new Map<string, { skill: string; included: AnalyticsItem[]; missing: AnalyticsItem[] }>();
  for (const item of items) {
    for (const skill of item.jdSkills) {
      const group = groups.get(skill) ?? { skill, included: [], missing: [] };
      (item.matchedSkills.includes(skill) ? group.included : group.missing).push(item);
      groups.set(skill, group);
    }
  }
  return [...groups.values()].map(group => ({ ...group, total: group.included.length + group.missing.length }))
    .sort((a, b) => b.total - a.total || a.skill.localeCompare(b.skill)).slice(0, limit);
}

const lagLabels = ["0–3 天", "4–7 天", "8–14 天", ">14 天"];
const visaLabels = { available: "明确提供", unavailable: "明确不提供", unclear: "未确认" };
const countryLabels = { US: "美国", CN: "中国" };

function groupKeys(item: AnalyticsItem, dimension: Dimension): [key: string, label: string][] {
  switch (dimension) {
    case "resume": return item.resume ? [[`${item.resume.id}:${item.resume.version}`, `${item.resume.name} v${item.resume.version}`]] : [];
    case "lag": {
      const days = item.applyLagDays;
      if (days === null || days < 0) return [];
      const bucket = days < 4 ? 0 : days < 8 ? 1 : days < 15 ? 2 : 3;
      return [[String(bucket), lagLabels[bucket]]];
    }
    case "level": return item.careerLevel ? [[item.careerLevel, careerLevels[item.careerLevel]]] : [];
    case "visa": return item.visa ? [[item.visa, visaLabels[item.visa]]] : [];
    case "role": return item.categories.map(category => [category, jobCategories[category]]);
    case "country": return item.countries.map(country => [country, countryLabels[country]]);
  }
}

export function groupRows(items: readonly AnalyticsItem[], dimension: Dimension) {
  const groups = new Map<string, { key: string; label: string; items: AnalyticsItem[] }>();
  for (const item of items) {
    const labels = groupKeys(item, dimension);
    for (const [key, label] of labels.length ? labels : [["", dimension === "role" ? "未分类岗位" : "未知"]]) {
      const group = groups.get(key) ?? { key, label, items: [] };
      group.items.push(item);
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((a, b) => Number(!a.key) - Number(!b.key)
    || (dimension === "lag" ? a.key.localeCompare(b.key) : b.items.length - a.items.length || a.label.localeCompare(b.label)))
    .map(group => ({
      ...group, ...responseCounts(group.items),
      items: group.items.sort((a, b) => OUTCOMES.indexOf(a.outcome) - OUTCOMES.indexOf(b.outcome)),
    }));
}

export function linkedItems(items: readonly AnalyticsItem[], filter: LinkedFilter) {
  switch (filter.kind) {
    case "skill": return items.filter(item => item.jdSkills.includes(filter.skill));
    case "application": return items.filter(item => item.id === filter.id);
    case "group": return groupRows(items, filter.dimension).find(group => group.key === filter.key)?.items ?? [];
    case "stage": return items.filter(item => stageTimes(item).has(filter.stage));
    case "match": return items.filter(item => matchGroup(item) === filter.group);
    case "cohort": return items.filter(item => new Date(monday(new Date(item.appliedAt))).toISOString().slice(0, 10) === filter.week);
  }
}

// ---------------------------------------------------------------------------------------------
// Stage analytics (v2). Pipeline: 投递 → 筛选 → 笔试/OA → 面试 → Offer. A stage that was
// skipped (applied straight to interview) is not "reached", so it neither helps nor hurts that
// stage's conversion. Rates always come with n/N; N < SMALL_SAMPLE is flagged.

export const PIPELINE = ["applied", "screening", "oa", "interview", "offer"] as const;
export type PipelineStage = typeof PIPELINE[number];
export type OpenStage = Exclude<PipelineStage, "offer">;
export const STAGE_LABELS: Record<PipelineStage, string> = { applied: "投递", screening: "筛选", oa: "笔试 / OA", interview: "面试", offer: "Offer" };
/** Days at a stage with no news before it counts as concluded ("没回音"); applied matches GHOST_DAYS. */
export const STAGE_TIMEOUT_DAYS: Record<OpenStage, number> = { applied: 21, screening: 21, oa: 14, interview: 14 };
export const SMALL_SAMPLE = 5;
export const UNSPLIT_INTERVIEW = "面试（未细分）";
const PRESET_ROUNDS = ["一面", "二面", "三面", "终面"];

export type Ratio = { n: number; total: number; rate: number | null; small: boolean };
export const ratio = (n: number, total: number): Ratio => ({ n, total, rate: total ? n / total : null, small: total < SMALL_SAMPLE });

export type StageFate = "advanced" | "rejected" | "withdrawn" | "stalled" | "pending";
export const FATES: StageFate[] = ["advanced", "rejected", "stalled", "withdrawn", "pending"];
export const FATE_LABELS: Record<StageFate, string> = { advanced: "进入下一步", rejected: "被拒", stalled: "没回音", withdrawn: "撤回", pending: "仍在等待" };

const pipelineIndex = (status: string) => status === "accepted" ? PIPELINE.indexOf("offer") : PIPELINE.indexOf(status as PipelineStage);

/** When the application first reached each pipeline stage (applied = the analytics applied time). */
export function stageTimes(item: AnalyticsItem) {
  const times = new Map<PipelineStage, number>([["applied", Date.parse(item.appliedAt)]]);
  for (const event of item.timeline) {
    const index = pipelineIndex(event.status);
    if (index < 1) continue;
    const time = Date.parse(event.at), stage = PIPELINE[index];
    if (!times.has(stage) || time < times.get(stage)!) times.set(stage, time);
  }
  if (pipelineIndex(item.status) > 0 && !times.has(PIPELINE[pipelineIndex(item.status)])) {
    times.set(PIPELINE[pipelineIndex(item.status)], Math.max(...times.values()));
  }
  return times;
}

function furthest(times: Map<PipelineStage, number>) {
  return Math.max(...[...times.keys()].map(stage => PIPELINE.indexOf(stage)));
}

/** What happened after the application reached `stage` (it must have), judged at `now`. */
export function stageFate(item: AnalyticsItem, stage: OpenStage, now: Date, since?: number): StageFate {
  const times = stageTimes(item);
  if (furthest(times) > PIPELINE.indexOf(stage)) return "advanced";
  if (item.status === "rejected" || item.timeline.some(event => event.status === "rejected")) return "rejected";
  if (item.status === "withdrawn") return "withdrawn";
  // Last news at this stage; "saved" (recorded when the job is first tracked) is not news.
  const last = Math.max(since ?? times.get(stage) ?? 0, ...item.timeline.filter(event => event.status !== "saved").map(event => Date.parse(event.at)).filter(Number.isFinite));
  return now.getTime() - last >= STAGE_TIMEOUT_DAYS[stage] * DAY ? "stalled" : "pending";
}

type FateCounts = Record<StageFate, number>;
const emptyFates = (): FateCounts => ({ advanced: 0, rejected: 0, withdrawn: 0, stalled: 0, pending: 0 });
/** Conversion = advanced ÷ (advanced + rejected + stalled): withdrawn and still-waiting are left out. */
const conversionOf = (fates: FateCounts) => ratio(fates.advanced, fates.advanced + fates.rejected + fates.stalled);

export type StageRow = { stage: PipelineStage; reached: number; fates: FateCounts; conversion: Ratio | null };

/** One row per pipeline stage: how many reached it and what happened next. Offer has no "next". */
export function stageConversions(items: readonly AnalyticsItem[], now: Date): StageRow[] {
  return PIPELINE.map(stage => {
    const fates = emptyFates();
    let reached = 0;
    for (const item of items) {
      if (!stageTimes(item).has(stage)) continue;
      reached++;
      if (stage !== "offer") fates[stageFate(item, stage, now)]++;
    }
    return { stage, reached, fates, conversion: stage === "offer" ? null : conversionOf(fates) };
  });
}

/** The interview rounds an application went through, in order ("面试（未细分）" when none were recorded). */
export function interviewRounds(item: AnalyticsItem) {
  const events = item.timeline.filter(event => event.status === "interview");
  const rounds: { label: string; at: number }[] = [];
  for (const event of events) {
    if (event.detail && !rounds.some(round => round.label === event.detail)) rounds.push({ label: event.detail, at: Date.parse(event.at) });
  }
  if (!rounds.length && stageTimes(item).has("interview")) rounds.push({ label: UNSPLIT_INTERVIEW, at: stageTimes(item).get("interview")! });
  return rounds;
}

export type RoundRow = { label: string; reached: number; fates: FateCounts; conversion: Ratio };

/** Per interview round: a later round or an offer counts as advancing. Presets first, then the rest by volume. */
export function interviewRoundRows(items: readonly AnalyticsItem[], now: Date): RoundRow[] {
  const rows = new Map<string, RoundRow>();
  for (const item of items) {
    const rounds = interviewRounds(item);
    const offer = stageTimes(item).has("offer");
    rounds.forEach((round, index) => {
      const row = rows.get(round.label) ?? { label: round.label, reached: 0, fates: emptyFates(), conversion: ratio(0, 0) };
      row.reached++;
      row.fates[index < rounds.length - 1 || offer ? "advanced" : stageFate(item, "interview", now, round.at)]++;
      rows.set(round.label, row);
    });
  }
  const rank = (label: string) => PRESET_ROUNDS.includes(label) ? PRESET_ROUNDS.indexOf(label) : label === UNSPLIT_INTERVIEW ? PRESET_ROUNDS.length : PRESET_ROUNDS.length + 1;
  return [...rows.values()].map(row => ({ ...row, conversion: conversionOf(row.fates) }))
    .sort((a, b) => rank(a.label) - rank(b.label) || b.reached - a.reached || a.label.localeCompare(b.label));
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return !sorted.length ? null : sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * Days spent at each stage, from reaching it to the next recorded status change (a new interview
 * round does not end the interview stage). Applications still at the stage are not counted.
 */
export function stageDurations(items: readonly AnalyticsItem[]) {
  return PIPELINE.filter((stage): stage is OpenStage => stage !== "offer").map(stage => {
    const days: number[] = [];
    for (const item of items) {
      const start = stageTimes(item).get(stage);
      if (start === undefined) continue;
      const next = item.timeline.map(event => ({ ...event, time: Date.parse(event.at) }))
        .find(event => event.time > start && event.status !== stage && event.status !== "saved" && (stage !== "applied" || event.status !== "applied"));
      if (next) days.push((next.time - start) / DAY);
    }
    return { stage, n: days.length, median: median(days), min: days.length ? Math.min(...days) : null, max: days.length ? Math.max(...days) : null, small: days.length < SMALL_SAMPLE };
  });
}

/**
 * Cumulative reply rate N days after applying, per application week (New York Monday). A point
 * only counts applications at least N days old, so recent weeks don't drag the curve down.
 * Withdrawn applications without a reply are left out.
 */
export function responseCurves(items: readonly AnalyticsItem[], now: Date, { maxDay = 28, weeks = 6 } = {}) {
  const usable = items.filter(item => item.outcome !== "withdrawn" || item.firstResponseDays !== null);
  const curve = (group: readonly AnalyticsItem[]) => {
    const points: (Ratio & { day: number })[] = [];
    for (let day = 0; day <= maxDay; day++) {
      const eligible = group.filter(item => now.getTime() - Date.parse(item.appliedAt) >= day * DAY);
      if (!eligible.length) break;
      points.push({ day, ...ratio(eligible.filter(item => item.firstResponseDays !== null && item.firstResponseDays <= day).length, eligible.length) });
    }
    return points;
  };
  const cohorts = new Map<number, AnalyticsItem[]>();
  for (const item of usable) {
    const week = monday(new Date(item.appliedAt));
    cohorts.set(week, [...cohorts.get(week) ?? [], item]);
  }
  const recent = [...cohorts.entries()].sort((a, b) => a[0] - b[0]).slice(-weeks);
  return {
    maxDay,
    all: curve(usable),
    cohorts: recent.map(([week, group]) => ({ week: new Date(week).toISOString().slice(0, 10), size: group.length, points: curve(group) })),
  };
}

export const MATCH_GROUPS = [
  { key: "low", label: "<40", min: 0, max: 40 },
  { key: "mid", label: "40–70", min: 40, max: 70 },
  { key: "high", label: "≥70", min: 70, max: 101 },
  { key: "unknown", label: "无法计算", min: NaN, max: NaN },
] as const;
export type MatchGroup = typeof MATCH_GROUPS[number]["key"];
export function matchGroup(item: AnalyticsItem): MatchGroup {
  const score = item.matchScore;
  return score === null ? "unknown" : MATCH_GROUPS.find(group => score >= group.min && score < group.max)?.key ?? "high";
}

/** Reply and interview rates by match score at apply time (mature applications only). */
export function matchOutcomes(items: readonly AnalyticsItem[]) {
  return MATCH_GROUPS.map(group => {
    const members = items.filter(item => matchGroup(item) === group.key);
    const { replied, mature } = responseCounts(members);
    const interviewed = members.filter(item => item.outcome === "interview" || item.outcome === "offer").length;
    return { ...group, items: members, replied: ratio(replied, mature), interviewed: ratio(interviewed, mature) };
  });
}
