"use client";

import { ClassificationTags } from "@/modules/screening/ui/job-classification";
import type { ReactNode } from "react";
import { Check, ChevronRight, EyeOff, MapPin, Plus, RefreshCw } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import { Job } from "@/modules/jobs/ui/types";
import { relativeTime } from "@/shared/i18n/relative-time";
import { techTags, type TechTag } from "@/shared/lib/tech-tags";
import { TagChip } from "@/shared/ui/tag-filter";

export function JobCard({ job, onClick, onAdd, adding, activeTags = [], onTag, selected = false, onHide, now }: { job: Job; onClick: () => void; onAdd: () => void; adding: boolean;
  activeTags?: TechTag[]; onTag?: (tag: TechTag) => void; selected?: boolean; onHide?: () => void; /** Render time, so "today" is stable. */ now?: number }) {
  const { t } = useLanguage();
  const stack = techTags((job.classification?.techStack ?? []).map(item => item.name));
  const active = new Set(activeTags.map(tag => tag.key));
  const unseen = !job.seen_at;
  return <article data-job-id={job.id} aria-current={selected ? "true" : undefined} className={`job-card group flex items-start gap-3 ${selected ? "!border-radar-blue ring-2 ring-radar-blue/20" : ""} ${job.hidden_at ? "opacity-60" : ""}`}>
    <div className="min-w-0 flex-1">
    <button onClick={onClick} className="w-full min-w-0 text-left" aria-label={t("查看 {0} 的 {1}", job.company, job.title)}>
      <div className="flex gap-4"><div className="company-mark">{job.company.slice(0, 2).toUpperCase()}</div><div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-4"><div><p className="flex items-center gap-1.5 text-xs font-medium text-radar-subtle">{unseen && <span className="rounded-full bg-radar-blue px-1.5 text-[10px] font-bold text-white" aria-label={t("未看过")}>{t("新")}</span>}{job.company}</p><h3 className="mt-1 text-[17px] font-semibold tracking-[-.02em] text-radar-ink group-hover:text-radar-blue-hover">{job.title}</h3></div><ChevronRight className="mt-2 shrink-0 text-radar-faint" size={19} /></div>
        <ClassificationTags analysis={job.classification} />
        <FreshnessBadge job={job} now={now} />{job.match && <MatchBadge score={job.match.score} />}
        <div className="mt-4 flex flex-wrap gap-2"><Tag icon={<MapPin />} text={job.location === "未注明" ? t("未注明") : job.location} />{job.workplace_type && <Tag text={job.workplace_type} />}{job.employment_type && <Tag text={job.employment_type} />}{job.salary && <Tag text={job.salary} />}</div>
        <div className="mt-4 flex items-center justify-between text-xs text-radar-subtle"><span>{job.department || job.source_name}</span><span>{job.publication_verified ? relativeTime(t, job.posted_at) : t("首次发现 {0}", relativeTime(t, job.first_seen_at))}</span></div>
      </div></div>
    </button>
    {onTag && stack.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5 pl-[3.75rem]" aria-label={t("职位技术栈")}>
      {stack.slice(0, 6).map(tag => <TagChip key={tag.key} tag={tag} active={active.has(tag.key)} onSelect={onTag} />)}
      {stack.length > 6 && <span className="tag">+{stack.length - 6}</span>}
    </div>}
    </div>
    <button onClick={onAdd} disabled={adding} aria-label={job.application_id ? t("编辑 {0} 的申请记录", job.title) : t("将 {0} 加入申请职位状态", job.title)} title={job.application_id ? t("已加入，点击编辑申请记录") : t("加入申请职位状态")} className="grid size-10 shrink-0 place-items-center rounded-xl border border-radar-border bg-radar-soft text-radar-strong transition hover:bg-radar-hover disabled:opacity-50">{adding ? <RefreshCw size={17} className="animate-spin" /> : job.application_id ? <Check size={18} /> : <Plus size={18} />}</button>
    {onHide && !job.hidden_at && <button onClick={onHide} aria-label={t("隐藏 {0}", job.title)} title={t("隐藏（不感兴趣）")} className="grid size-10 shrink-0 place-items-center rounded-xl border border-radar-line text-radar-subtle transition hover:bg-radar-tint"><EyeOff size={17} /></button>}
  </article>;
}

/** Skill coverage of the best resume (0–100). */
export function MatchBadge({ score }: { score: number }) {
  const { t } = useLanguage();
  const tone = score >= 70 ? "!bg-emerald-50 !text-emerald-800 !border-emerald-200" : score >= 40 ? "" : "!bg-gray-100 !text-gray-700";
  return <span className={`tag mt-2 ml-1.5 ${tone}`} title={t("技能匹配度：简历覆盖的 JD 技能比例")}>{t("匹配 {0}%", score)}</span>;
}

export function Tag({ icon, text }: { icon?: ReactNode; text: string }) { return <span className="tag">{icon && <span className="[&>svg]:size-3">{icon}</span>}{text}</span>; }

export function FreshnessBadge({ job, now }: { job: Job; now?: number }) {
  const { t, locale } = useLanguage();
  const format = (stamp: string, time = false) => new Date(stamp).toLocaleString(locale, { timeZone: "America/New_York",
    year: "numeric", month: "short", day: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit" } : {}) });
  const published = job.publication_verified === 1;
  const today = (stamp: string | number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(stamp));
  if (published) return <span className="tag mt-2">{now !== undefined && today(job.posted_at) === today(now) ? t("今日发布") : format(job.posted_at)}</span>;
  const reasons = { gap: "距离上次有效扫描较久", scan_range: "超出上次扫描范围", other_source: "其他来源较早已发现",
    listing_date: "收录时间较早，无法确认新出现", legacy: "历史数据无法确认新出现", untracked: "缺少可比对的职位编号或快照" };
  const range = job.appeared_after ? t("在 {0} 与 {1} 之间出现", format(job.appeared_after, true), format(job.first_seen_at, true)) : "";
  const label = job.freshness === "baseline" ? "存量" : job.freshness === "new" ? "新出现" : "疑似新增";
  const why = job.freshness_reason ? t(reasons[job.freshness_reason] ?? "历史数据无法确认新出现") : "";
  return <span className={`tag mt-2 ${job.freshness === "new" ? "" : "!bg-gray-100 !text-gray-700"}`}
    title={[why, range].filter(Boolean).join(" · ")}>{t(label)}</span>;
}
