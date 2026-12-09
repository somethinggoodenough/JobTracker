"use client";
import { useState, type FormEvent } from "react";
import { careerLevels, jobCategories, type CareerLevel, type JobCategory } from "@/modules/screening/domain/classification";
import type { ScreeningRules } from "@/modules/screening/domain/defaults";
import {
  coarseFor, EARLY_CAREER_LEVELS, KEYWORD_FIELDS, KEYWORD_LIMITS, levelsLimitExperience, loosensLevelRules, MID_LEVEL_YEARS, profileCountries, profileScope,
  REQUIRED_YEARS, RETENTION_DAYS, UNDATED_LIMIT, type KeywordField, type ProfileCountry, type SearchProfile,
} from "@/modules/screening/domain/profile";
import { usesPlaceholders } from "@/modules/screening/domain/prompt";
import type { ScreeningSettings } from "@/modules/screening";
import { sendJson, useApi } from "@/shared/ui/use-api";
import { useLanguage } from "@/shared/i18n/language-provider";

type Loaded = { settings: ScreeningSettings; defaults: ScreeningRules; ruleRejections: { runs: number; perRun: Record<string, number> } };
type Status = { dailyBudget: { limit: number | null } };
const toggle = <T extends string>(list: T[], value: T, on: boolean, order: readonly T[]) =>
  order.filter(item => item === value ? on : list.includes(item));
const LEVELS = Object.keys(careerLevels) as CareerLevel[], CATEGORIES = Object.keys(jobCategories) as JobCategory[];
const COUNTRIES = Object.keys(profileCountries) as ProfileCountry[];
const KEYWORD_LABELS: Record<KeywordField, [string, string]> = {
  requiredKeywords: ["必须包含的关键词", "标题或 JD 至少包含其中一个；留空不限制"],
  excludedKeywords: ["排除关键词", "标题或 JD 包含任意一个即排除"],
  extraTechnicalKeywords: ["额外相关技术关键词", "补充内置的软件、AI、数据、量化等技术线索"],
};
type Words = Record<KeywordField, string>;
const wordsOf = (profile: SearchProfile) => Object.fromEntries(KEYWORD_FIELDS.map(field => [field, profile[field].join("\n")])) as Words;
const splitWords = (text: string) => [...new Set(text.split(/[\n,，;；]+/).map(v => v.trim()).filter(Boolean))];
const yearsText = (value: number | null) => value === null ? "" : String(value);
type Draft = { from: ScreeningSettings; profile: SearchProfile; retention: string; undated: string; years: string; words: Words };
const draftOf = (from: ScreeningSettings, profile: SearchProfile): Draft => ({
  from, profile, retention: String(profile.retentionDays), undated: String(profile.undatedLimit), years: yearsText(profile.maxRequiredYears), words: wordsOf(profile),
});

/**
 * Settings → 求职偏好. The profile is also the first screening round: free local rules
 * derived from it (coarseFor) run before the AI, which then judges the same preferences.
 */
export default function SearchProfileSettings({ syncing }: { syncing: boolean }) {
  const { t } = useLanguage();
  const [version, setVersion] = useState(0);
  const { data, error: loadError, loading } = useApi<Loaded>("/api/ai/screening", version);
  const { data: status } = useApi<Status>("/api/ai/status");
  // Draft: adopt the loaded settings once per load, then edit locally.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [anyLevel, setAnyLevel] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  if (data && draft?.from !== data.settings) {
    setDraft(draftOf(data.settings, data.settings.profile));
    setAnyLevel(data.settings.profile.careerLevels.length === 0);
  }
  if (!data || !draft) return <section className="rounded-2xl border border-radar-border bg-white/80 p-5">
    {loadError ? <><p role="alert" className="text-sm text-red-700">{t(loadError)}</p><button className="icon-button mt-3" onClick={() => setVersion(v => v + 1)}>{t("重新读取设置")}</button></>
      : <p role="status" className="text-sm text-radar-muted">{loading ? t("读取设置中…") : ""}</p>}
  </section>;

  const saved = data.settings.profile, profile = draft.profile;
  const edit = (changes: Partial<Draft>) => { setDraft({ ...draft, ...changes }); setNotice(""); setError(""); };
  const update = (changes: Partial<SearchProfile>) => edit({ profile: { ...profile, ...changes } });
  const levels = anyLevel ? [] : profile.careerLevels;
  const retention = Number(draft.retention), undated = Number(draft.undated);
  const years = draft.years.trim() === "" ? null : Number(draft.years);
  const keywords = Object.fromEntries(KEYWORD_FIELDS.map(field => [field, splitWords(draft.words[field])])) as Record<KeywordField, string[]>;
  const next: SearchProfile = { ...profile, careerLevels: levels, maxRequiredYears: years, ...keywords, retentionDays: retention, undatedLimit: undated };
  const dirty = JSON.stringify(next) !== JSON.stringify(saved);
  const limitsYears = levelsLimitExperience(levels), earlyOnly = limitsYears && levels.every(level => EARLY_CAREER_LEVELS.includes(level));

  // What the change does, shown before saving.
  const firstRoundChanged = JSON.stringify(coarseFor(next)) !== JSON.stringify(coarseFor(saved));
  const scopeChanged = profileScope(next) !== profileScope(saved);
  const levelRejected = data.ruleRejections.perRun.level ?? 0;
  const relaxesLevels = loosensLevelRules(saved, next);
  const limit = status?.dailyBudget.limit ?? null;
  const customPrompt = !usesPlaceholders(data.settings.aiPrompt);

  function setLevels(nextLevels: CareerLevel[]) {
    // Allowing mid-level (≈3–5 years) needs a wider experience limit; suggest it once.
    const addsMid = nextLevels.includes("mid") && !profile.careerLevels.includes("mid");
    const widen = addsMid && years !== null && years < MID_LEVEL_YEARS;
    edit({ profile: { ...profile, careerLevels: nextLevels }, ...(widen ? { years: String(MID_LEVEL_YEARS) } : {}) });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!anyLevel && !levels.length) { setError("请至少选择一个级别，或选择“不限级别”"); return; }
    if (!profile.categories.length) { setError("至少选择一个岗位方向"); return; }
    if (!profile.countries.length) { setError("至少选择一个目标国家"); return; }
    if (years !== null && (!Number.isInteger(years) || years < REQUIRED_YEARS.min || years > REQUIRED_YEARS.max)) { setError("经验年限上限请填 0–30 的整数，留空表示不限制"); return; }
    if (KEYWORD_FIELDS.some(field => keywords[field].length > KEYWORD_LIMITS.count || keywords[field].some(word => word.length > KEYWORD_LIMITS.length))) { setError("每组关键词最多 50 个，每个最多 80 字符"); return; }
    if (!Number.isInteger(retention) || retention < RETENTION_DAYS.min || retention > RETENTION_DAYS.max) { setError("保留天数请填 1–30 的整数"); return; }
    if (!Number.isInteger(undated) || undated < UNDATED_LIMIT.min || undated > UNDATED_LIMIT.max) { setError("无日期职位上限请填 0–200 的整数"); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      await sendJson("/api/ai/screening", "PATCH", { profile: next, version: data!.settings.version });
      setVersion(v => v + 1);
      setNotice("已保存，从下一次同步开始生效。");
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败，请重试"); }
    finally { setSaving(false); }
  }

  const box = "flex items-start gap-2 text-sm leading-6 text-radar-muted";
  const local = "mt-2 rounded-lg bg-radar-soft px-3 py-2 text-xs leading-6 text-radar-muted";
  const keywordCount = KEYWORD_FIELDS.reduce((n, field) => n + keywords[field].length, 0);
  return <form onSubmit={save} aria-label={t("求职偏好设置")} className="space-y-5">
    <div className="text-sm leading-6 text-radar-muted">
      <p>{t("求职偏好决定抓取和收录哪些职位，分两轮生效：")}</p>
      <ol className="mt-1 list-decimal pl-5">
        <li>{t("本地初筛（免费）：按下面每一项标注的规则，先排除明显不符合的职位；")}</li>
        <li>{t("AI 筛选（消耗额度）：DeepSeek 按同样的国家、级别和方向判断，并标注级别、方向和技术栈。")}</li>
      </ol>
      <p className="mt-1">{t("不在范围内的职位不会收录；已入库的职位按当前范围显示，不会被删除。")}</p>
    </div>
    <fieldset disabled={saving} className="min-w-0 space-y-5">
      <section className="rounded-2xl border border-radar-border bg-white/80 p-5">
        <h2 className="font-semibold text-radar-strong">{t("目标国家")}</h2>
        <p className="mt-1 text-xs text-radar-muted">{t("按实际工作地点判断，至少选择一个。")}</p>
        <div className="mt-3 flex flex-wrap gap-5">{COUNTRIES.map(code => <label key={code} className={box}>
          <input type="checkbox" className="mt-1 accent-radar-strong" checked={profile.countries.includes(code)} onChange={e => update({ countries: toggle(profile.countries, code, e.target.checked, COUNTRIES) })} />{t(profileCountries[code])}</label>)}</div>
        <p className={local}>{t("本地初筛：工作地点明确在所选国家以外的职位直接排除；地点不明确的交给 AI 判断。")}</p>
      </section>

      <section className="rounded-2xl border border-radar-border bg-white/80 p-5">
        <h2 className="font-semibold text-radar-strong">{t("级别")}</h2>
        <div className="mt-3 flex flex-wrap gap-5">
          <label className={box}><input type="radio" name="level-mode" className="mt-1 accent-radar-strong" checked={!anyLevel} onChange={() => { setAnyLevel(false); if (!profile.careerLevels.length) update({ careerLevels: data.defaults.profile.careerLevels }); }} />{t("只要这些级别")}</label>
          <label className={box}><input type="radio" name="level-mode" className="mt-1 accent-radar-strong" checked={!!anyLevel} onChange={() => { setAnyLevel(true); setNotice(""); }} />{t("不限级别")}</label>
        </div>
        {!anyLevel && <div className="mt-3 grid gap-2 sm:grid-cols-3">{LEVELS.map(level => <label key={level} className={box}>
          <input type="checkbox" className="mt-1 accent-radar-strong" checked={profile.careerLevels.includes(level)} onChange={e => setLevels(toggle(profile.careerLevels, level, e.target.checked, LEVELS))} />{t(careerLevels[level])}</label>)}</div>}
        {limitsYears && <div className="mt-4">
          <label htmlFor="profile-max-years" className="text-sm text-radar-strong">{t("必备工作经验上限（年）")}</label>
          <input id="profile-max-years" type="number" min={REQUIRED_YEARS.min} max={REQUIRED_YEARS.max} step="1" value={draft.years} placeholder={t("不限制")}
            onChange={e => edit({ years: e.target.value })} className="source-input mt-2 block w-32" />
          <p className="mt-1 text-xs leading-6 text-radar-muted">{t("JD 明确要求的最低年限超过这个数就排除；“优先”经验不算。留空不限制。勾选中级时建议 5。")}</p>
        </div>}
        <p className={local}>{!limitsYears ? t("本地初筛：不按级别排除，所有级别都交给 AI 标注。")
          : [t("本地初筛：排除 Senior / Staff / 管理岗位标题。"), years !== null && t("明确要求超过 {0} 年经验的职位也会排除。", years),
            earlyOnly && t("还要求标题或 JD 有实习、应届、初级或 0–2 年经验的线索。")].filter(Boolean).join(" ")}</p>
        <p className="mt-2 text-xs leading-6 text-radar-muted">{t("不论是否限定，AI 都会标注级别，职位列表可以按级别筛选。中级约为要求 3–5 年经验；资深为 Senior / Staff / 管理岗位或要求 5 年以上。")}</p>
      </section>

      <section className="rounded-2xl border border-radar-border bg-white/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold text-radar-strong">{t("岗位方向")}</h2>
          <div className="flex gap-2"><button type="button" className="icon-button !py-1" onClick={() => update({ categories: CATEGORIES })}>{t("全选")}</button><button type="button" className="icon-button !py-1" onClick={() => update({ categories: [] })}>{t("清空")}</button></div></div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{CATEGORIES.map(category => <label key={category} className={box}>
          <input type="checkbox" className="mt-1 accent-radar-strong" checked={profile.categories.includes(category)} onChange={e => update({ categories: toggle(profile.categories, category, e.target.checked, CATEGORIES) })} />{t(jobCategories[category])}</label>)}</div>
        <p className="mt-2 text-xs leading-6 text-radar-muted">{t("职位符合任一选中方向即可收录（由 AI 判断方向）。")}</p>
        <label className={`${box} mt-3`}><input type="checkbox" className="mt-1 accent-radar-strong" checked={profile.technicalOnly} onChange={e => update({ technicalOnly: e.target.checked })} />
          <span>{t("本地初筛：排除明确非技术岗位，以及找不到软件、数据、量化等技术职责线索的职位")}</span></label>
        <details className="mt-3 rounded-lg border border-radar-border px-3 py-2" open={keywordCount > 0 || undefined}>
          <summary className="cursor-pointer text-sm text-radar-strong">{t("关键词（可选）")}{keywordCount > 0 && <span className="ml-2 text-xs text-radar-muted">{t("已设置 {0} 个", keywordCount)}</span>}</summary>
          <div className="mt-3 grid gap-4 md:grid-cols-3">{KEYWORD_FIELDS.map(field => <div key={field} className="min-w-0">
            <label htmlFor={`profile-${field}`} className="text-sm text-radar-strong">{t(KEYWORD_LABELS[field][0])}</label>
            <textarea id={`profile-${field}`} value={draft.words[field]} rows={3} maxLength={4050} className="source-input mt-2 w-full resize-y"
              onChange={e => edit({ words: { ...draft.words, [field]: e.target.value } })} />
            <p className="mt-1 text-xs leading-5 text-radar-muted">{t(KEYWORD_LABELS[field][1])}{t("。每行一个或逗号分隔，不区分大小写，按文字匹配。")}</p></div>)}</div>
        </details>
      </section>

      <section className="grid gap-4 rounded-2xl border border-radar-border bg-white/80 p-5 sm:grid-cols-2">
        <div><label htmlFor="profile-retention" className="font-semibold text-radar-strong">{t("保留天数")}</label>
          <input id="profile-retention" type="number" min={RETENTION_DAYS.min} max={RETENTION_DAYS.max} step="1" value={draft.retention} onChange={e => edit({ retention: e.target.value })} className="source-input mt-2 block w-32" />
          <p className="mt-1 text-xs leading-6 text-radar-muted">{t("有发布日期按发布日计算，无日期按首次发现计算。申请记录不受影响。")}</p></div>
        <div><label htmlFor="profile-undated" className="font-semibold text-radar-strong">{t("每个来源无日期职位上限")}</label>
          <input id="profile-undated" type="number" min={UNDATED_LIMIT.min} max={UNDATED_LIMIT.max} step="1" value={draft.undated} onChange={e => edit({ undated: e.target.value })} className="source-input mt-2 block w-32" />
          <p className="mt-1 text-xs leading-6 text-radar-muted">{t("没有发布日期的来源每次同步最多读取这么多条。设为 0 只抓有日期的职位。")}</p></div>
      </section>
    </fieldset>

    {dirty && <section aria-label={t("修改的影响")} className="rounded-2xl border border-radar-border bg-radar-soft p-5 text-sm leading-6 text-radar-muted">
      <h2 className="font-semibold text-radar-strong">{t("保存后的影响")}</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {relaxesLevels && <li>{data.ruleRejections.runs
          ? t("最近 {0} 次同步平均每次有 {1} 条候选因级别在粗筛被排除；放宽后它们会交给 AI 审核（审核过的会缓存）。", data.ruleRejections.runs, levelRejected)
          : t("还没有粗筛统计，无法估算新增的 AI 审核量。")}
          {data.ruleRejections.runs > 0 && limit !== null && limit > 0 && levelRejected > 0 && t(" 约为每日额度 {0} 次的 {1}%。", limit, Math.round(levelRejected / limit * 100))}</li>}
        {firstRoundChanged && !relaxesLevels && <li>{t("本地初筛条件改变：之后抓到的职位按新条件预筛。")}</li>}
        {(scopeChanged || firstRoundChanged) && <li>{t("旧的 AI 判断缓存不再适用：之后抓到的职位会按新设置重新审核，会产生模型费用。已入库的职位不会删除，列表只显示新范围内的职位。")}</li>}
        {scopeChanged && customPrompt && <li className="text-amber-800">{t("你的自定义 prompt 没有使用 {{countries}}、{{careerLevels}}、{{categories}} 占位符，prompt 里写的范围不会随偏好改变（输出格式仍按偏好限定）。可以在“筛选与 AI”中恢复默认 prompt 或手动加入占位符。")}</li>}
        {retention < saved.retentionDays && <li>{t("保留期缩短到 {0} 天：下次同步会删除更早的职位。", retention)}</li>}
        {retention > saved.retentionDays && <li>{t("保留期延长到 {0} 天：已删除的职位不会恢复，之后抓到的职位保留更久。", retention)}</li>}
        {undated !== saved.undatedLimit && <li>{t("每个来源无日期职位上限改为 {0} 条。", undated)}</li>}
      </ul>
    </section>}

    <div className="flex flex-wrap items-center gap-3">
      <button type="submit" disabled={saving || !dirty} className="sync-button">{saving ? t("保存中…") : t("保存求职偏好")}</button>
      <button type="button" className="icon-button" disabled={saving} onClick={() => { setDraft(draftOf(draft.from, data.defaults.profile)); setAnyLevel(false); setNotice("已恢复默认草稿，点击保存后生效。"); }}>{t("恢复默认")}</button>
      {syncing && <span className="text-xs text-radar-muted">{t("当前同步继续使用启动时的设置；本次保存从下一次同步生效。")}</span>}
    </div>
    {notice && <p role="status" className="text-sm text-radar-strong">{t(notice)}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{t(error)}{/已在其他页面更新/.test(error) && <button type="button" className="icon-button ml-3 !py-1" onClick={() => { setError(""); setVersion(v => v + 1); }}>{t("重新读取设置")}</button>}</p>}
  </form>;
}
