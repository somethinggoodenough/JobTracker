"use client";

import { useState } from "react";
import { ArrowUpRight, Check, EyeOff, MapPin, Plus, RefreshCw, Undo2 } from "lucide-react";
import { ClassificationTags, JobAnalysisPanel } from "@/modules/screening/ui/job-classification";
import { useLanguage } from "@/shared/i18n/language-provider";
import { hiddenReasons, type HiddenReason } from "@/modules/jobs/domain/marks";
import type { Job } from "@/modules/jobs/ui/types";
import { FreshnessBadge, MatchBadge, Tag } from "@/modules/jobs/ui/job-card";

export type JobActions = {
  onAdd: () => void;
  adding: boolean;
  onHide: (reason: HiddenReason | null) => void;
  onUnhide: () => void;
};

/** Job description and screening evidence, with actions; used in the side pane and in the drawer. */
export function JobDetailContent({ job, actions, now }: { job: Job; actions: JobActions; now?: number }) {
  const { locale, t } = useLanguage();
  const [reason, setReason] = useState<HiddenReason | "">("");
  return <article aria-label={t("职位详情")}>
    <div className="flex flex-wrap items-center gap-2"><span className="tag">{job.source_name}</span>{job.hidden_at && <span className="tag !bg-gray-100 !text-gray-700">{t("已隐藏")}</span>}</div>
    <div className="mt-5 flex gap-4"><div className="company-mark !size-12 !rounded-2xl">{job.company.slice(0,2).toUpperCase()}</div><div className="min-w-0"><p className="text-sm text-radar-subtle">{job.company}</p><h2 className="mt-1 text-2xl font-semibold leading-tight tracking-[-.03em]">{job.title}</h2></div></div>

    <div className="mt-5 flex flex-wrap gap-2">
      <a href={job.apply_url || job.canonical_url} target="_blank" rel="noreferrer" className="sync-button">{t("前往申请")} <ArrowUpRight size={16} /></a>
      <button type="button" onClick={actions.onAdd} disabled={actions.adding} className="icon-button">
        {actions.adding ? <RefreshCw size={15} className="animate-spin" /> : job.application_id ? <Check size={15} /> : <Plus size={15} />}
        {job.application_id ? t("编辑申请记录") : job.match ? t("用推荐简历加入申请") : t("加入申请")}
      </button>
      {job.hidden_at
        ? <button type="button" onClick={actions.onUnhide} className="icon-button"><Undo2 size={15} />{t("取消隐藏")}</button>
        : <span className="flex items-center gap-1">
          <select aria-label={t("隐藏原因")} value={reason} onChange={event => setReason(event.target.value as HiddenReason | "")} className="source-input !py-1.5 text-xs">
            <option value="">{t("隐藏原因（可选）")}</option>
            {Object.entries(hiddenReasons).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
          </select>
          <button type="button" onClick={() => actions.onHide(reason || null)} className="icon-button"><EyeOff size={15} />{t("隐藏")}</button>
        </span>}
    </div>

    <ClassificationTags analysis={job.classification} />
    <FreshnessBadge job={job} now={now} />
    <div className="mt-5 flex flex-wrap gap-2"><Tag icon={<MapPin />} text={job.location === "未注明" ? t("未注明") : job.location} />{job.workplace_type && <Tag text={job.workplace_type} />}{job.employment_type && <Tag text={job.employment_type} />}{job.department && <Tag text={job.department} />}{job.salary && <Tag text={job.salary} />}</div>
    {job.match && <section aria-label={t("简历匹配")} className="mt-5 rounded-2xl border border-radar-line p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{t("简历匹配")}</h3><MatchBadge score={job.match.score} /></div>
      <p className="mt-2 text-radar-muted">{t("推荐简历：{0} v{1}", job.match.resume.name, job.match.resume.version)}</p>
      {job.match.matched.length > 0 && <p className="mt-2"><span className="text-radar-subtle">{t("已命中")}：</span>{job.match.matched.join("、")}</p>}
      {job.match.missing.length > 0 && <p className="mt-1"><span className="text-radar-subtle">{t("缺少")}：</span>{job.match.missing.join("、")}</p>}
      {!job.application_id && <p className="mt-2 text-xs text-radar-subtle">{t("加入申请时会默认选中这份简历，之后可以在申请记录中更换。")}</p>}
    </section>}
    <JobAnalysisPanel analysis={job.classification} />
    <div className="my-6 h-px bg-radar-line" />
    <div className="flex items-center justify-between gap-3"><h3 className="font-semibold">{t("职位描述")}</h3><span className="text-xs text-radar-subtle">{job.publication_verified ? t("发布于 ") : t("发布日期未知 · 首次发现于 ")}{new Date(job.publication_verified ? job.posted_at : job.first_seen_at).toLocaleDateString(locale)}</span></div>
    <div className="jd mt-4 whitespace-pre-wrap text-sm leading-7 text-radar-body">{job.description || t("该来源没有提供完整职位描述，请前往原始页面查看。")}</div>
  </article>;
}
