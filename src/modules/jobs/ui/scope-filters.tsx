"use client";

import { useEffect, useRef, useState } from "react";
import { Briefcase, ChevronDown, Globe2, Layers3, ShieldCheck, Sparkles } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import type { Translate } from "@/shared/i18n/translate";
import { careerLevels, jobCategories } from "@/modules/screening/domain/classification";
import { profileCountries } from "@/modules/screening/domain/profile";
import { ALL_VIEW, CATEGORIES, COUNTRIES, LEVELS, MAX_YEARS_OPTIONS, normalizeView, sameView, type JobView } from "@/modules/jobs/domain/view";

/** A dropdown of checkboxes; an empty selection means "all". */
function MultiCheck<T extends string>({ label, icon, options, labels, selected, allLabel, onChange }: {
  label: string; icon: React.ReactNode; options: readonly T[]; labels: Record<T, string>; selected: T[]; allLabel: string; onChange: (next: T[]) => void;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const summary = !selected.length ? allLabel : selected.length <= 2 ? selected.map(value => t(labels[value])).join("、") : t("已选 {0} 项", selected.length);
  // From "all" (nothing ticked), ticking one option selects just that option.
  const toggle = (value: T, on: boolean) => {
    const next = options.filter(option => option === value ? on : selected.includes(option));
    onChange(next.length === options.length ? [] : next);
  };
  return <div ref={box} className="relative">
    <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)} className="filter-field w-full text-left">
      {icon}<span className="min-w-0 flex-1 truncate">{summary}</span><ChevronDown size={14} className="shrink-0 text-radar-subtle" />
    </button>
    {open && <div role="group" aria-label={label} className="absolute left-0 right-0 z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-radar-line bg-white p-2 shadow-lg">
      <button type="button" aria-pressed={!selected.length} onClick={() => onChange([])} className={`mb-1 w-full rounded-lg px-2 py-1 text-left text-xs hover:bg-radar-tint ${selected.length ? "text-radar-accent-ink" : "bg-radar-soft font-semibold text-radar-strong"}`}>{allLabel}</button>
      {options.map(option => <label key={option} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-radar-tint">
        <input type="checkbox" value={option} className="accent-radar-strong" checked={selected.includes(option)} onChange={event => toggle(option, event.target.checked)} />
        <span>{t(labels[option])}</span></label>)}
    </div>}
  </div>;
}

/** Country, level, category, experience and work-authorization filters. */
export function ScopeFields({ view, onChange }: { view: JobView; onChange: (view: JobView) => void }) {
  const { t } = useLanguage();
  const set = (change: Partial<JobView>) => onChange(normalizeView({ ...view, ...change }));
  return <div className="space-y-3">
    <MultiCheck label={t("工作国家")} icon={<Globe2 size={16} />} options={COUNTRIES} labels={profileCountries} selected={view.countries} allLabel={t("中国和美国")} onChange={countries => set({ countries })} />
    <MultiCheck label={t("职业级别")} icon={<Sparkles size={16} />} options={LEVELS} labels={careerLevels} selected={view.levels} allLabel={t("全部级别")} onChange={levels => set({ levels })} />
    <MultiCheck label={t("岗位分类")} icon={<Layers3 size={16} />} options={CATEGORIES} labels={jobCategories} selected={view.categories} allLabel={t("全部岗位分类")} onChange={categories => set({ categories })} />
    <label className="filter-field"><Briefcase size={16} /><select aria-label={t("要求经验")} value={view.maxYears ?? ""} onChange={event => set({ maxYears: event.target.value === "" ? null : Number(event.target.value) })}>
      <option value="">{t("经验要求不限")}</option>{MAX_YEARS_OPTIONS.map(years => <option key={years} value={years}>{years === 0 ? t("不要求经验") : t("要求最多 {0} 年", years)}</option>)}
    </select></label>
    <label className="flex items-start gap-2 text-sm text-radar-muted"><input type="checkbox" role="switch" className="mt-1" checked={view.hideRestricted} onChange={event => set({ hideRestricted: event.target.checked })} />
      <span className="inline-flex items-start gap-1"><ShieldCheck size={14} className="mt-1 shrink-0" />{t("隐藏要求公民身份、安全许可或绿卡的职位")}</span></label>
  </div>;
}

/** "中国 · 实习、应届、初级 · 全部方向" */
export function viewSummary(t: Translate, view: JobView) {
  const v = normalizeView(view);
  const parts = [
    v.countries.length ? v.countries.map(code => t(profileCountries[code])).join("、") : t("中国和美国"),
    v.levels.length ? v.levels.map(level => t(careerLevels[level]).split(" · ").at(-1)).join("、") : t("全部级别"),
    v.categories.length ? (v.categories.length <= 2 ? v.categories.map(category => jobCategories[category]).join("、") : t("{0} 个方向", v.categories.length)) : t("全部方向"),
  ];
  if (v.maxYears !== null) parts.push(t("经验 ≤ {0} 年", v.maxYears));
  if (v.hideRestricted) parts.push(t("隐藏身份限制"));
  return parts.join(" · ");
}

/** Above the list: the scope in words, and save / restore / show all. */
export function ScopeBar({ view, defaultView, saving, onSave, onRestore, onShowAll }: {
  view: JobView; defaultView: JobView; saving: boolean; onSave: () => void; onRestore: () => void; onShowAll: () => void;
}) {
  const { t } = useLanguage();
  const isDefault = sameView(view, defaultView), isAll = sameView(view, ALL_VIEW);
  return <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-radar-line bg-white px-3 py-2 text-xs text-radar-muted" aria-label={t("显示范围")} role="region">
    <span className="font-medium text-radar-strong">{isDefault ? t("默认范围") : t("当前范围")}</span>
    <span className="min-w-0">{viewSummary(t, view)}</span>
    <span className="ml-auto flex flex-wrap gap-3">
      {!isDefault && <button type="button" disabled={saving} onClick={onSave} className="font-medium text-radar-accent-ink hover:underline disabled:opacity-50">{saving ? t("保存中…") : t("保存为默认")}</button>}
      {!isDefault && <button type="button" onClick={onRestore} className="text-radar-accent-ink hover:underline">{t("恢复默认范围")}</button>}
      {!isAll && <button type="button" onClick={onShowAll} className="text-radar-accent-ink hover:underline">{t("查看全部")}</button>}
    </span>
  </div>;
}
