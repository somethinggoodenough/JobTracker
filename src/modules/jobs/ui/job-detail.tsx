"use client";

import { ClassificationTags, JobAnalysisPanel } from "@/modules/screening/ui/job-classification";
import { ArrowUpRight, MapPin, X } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import { Job } from "@/modules/jobs/ui/types";
import { FreshnessBadge, Tag } from "@/modules/jobs/ui/job-card";

export function JobDetail({ job, onClose }: { job: Job; onClose: () => void }) {
  const { locale, t } = useLanguage();
  return <div className="fixed inset-0 z-50 flex justify-end bg-radar-overlay/30 backdrop-blur-[2px]" onMouseDown={onClose}>
    <article onMouseDown={e => e.stopPropagation()} className="h-full w-full max-w-2xl overflow-y-auto bg-radar-paper p-6 shadow-2xl sm:p-9">
      <div className="flex items-center justify-between"><span className="tag">{job.source_name}</span><button onClick={onClose} aria-label={t("关闭职位详情")} className="round-button"><X size={18} /></button></div>
      <div className="mt-10 flex gap-5"><div className="company-mark !size-14 !rounded-2xl">{job.company.slice(0,2).toUpperCase()}</div><div><p className="text-sm text-radar-subtle">{job.company}</p><h2 className="mt-1 text-3xl font-semibold leading-tight tracking-[-.04em]">{job.title}</h2></div></div>
      <ClassificationTags analysis={job.classification} />
      <FreshnessBadge job={job} />
      <div className="mt-6 flex flex-wrap gap-2"><Tag icon={<MapPin />} text={job.location === "未注明" ? t("未注明") : job.location} />{job.workplace_type && <Tag text={job.workplace_type} />}{job.employment_type && <Tag text={job.employment_type} />}{job.department && <Tag text={job.department} />}</div>
      <JobAnalysisPanel analysis={job.classification} />
      <div className="my-8 h-px bg-radar-line" /><div className="flex items-center justify-between"><h3 className="font-semibold">{t("职位描述")}</h3><span className="text-xs text-radar-subtle">{job.publication_verified ? t("发布于 ") : t("发布日期未知 · 首次发现于 ")}{new Date(job.publication_verified ? job.posted_at : job.first_seen_at).toLocaleDateString(locale)}</span></div>
      <div className="jd mt-5 whitespace-pre-wrap text-sm leading-7 text-radar-body">{job.description || t("该来源没有提供完整职位描述，请前往原始页面查看。")}</div>
      <a href={job.apply_url || job.canonical_url} target="_blank" rel="noreferrer" className="mt-10 flex w-full items-center justify-center gap-2 rounded-xl bg-radar-blue px-5 py-4 font-medium text-white transition hover:bg-radar-blue-hover">{t("前往申请")} <ArrowUpRight size={17} /></a>
    </article>
  </div>;
}
