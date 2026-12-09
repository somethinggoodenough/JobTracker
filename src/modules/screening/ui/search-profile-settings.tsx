"use client";
import { useState, type FormEvent } from "react";
import type { ScreeningRules } from "@/modules/screening/domain/defaults";
import { coarseFor, KEYWORD_FIELDS, KEYWORD_LIMITS, RETENTION_DAYS, UNDATED_LIMIT, type KeywordField, type SearchProfile } from "@/modules/screening/domain/profile";
import type { ScreeningSettings } from "@/modules/screening";
import { sendJson, useApi } from "@/shared/ui/use-api";
import { useLanguage } from "@/shared/i18n/language-provider";

type Loaded = { settings: ScreeningSettings; defaults: ScreeningRules };
const KEYWORD_LABELS: Record<KeywordField, [string, string]> = {
  requiredKeywords: ["必须包含的关键词", "标题或 JD 至少包含其中一个；留空不限制"],
  excludedKeywords: ["排除关键词", "标题或 JD 包含任意一个即排除"],
  extraTechnicalKeywords: ["额外相关技术关键词", "补充内置的软件、AI、数据、量化等技术线索"],
};
type Words = Record<KeywordField, string>;
const wordsOf = (profile: SearchProfile) => Object.fromEntries(KEYWORD_FIELDS.map(field => [field, profile[field].join("\n")])) as Words;
const splitWords = (text: string) => [...new Set(text.split(/[\n,，;；]+/).map(v => v.trim()).filter(Boolean))];
type Draft = { from: ScreeningSettings; profile: SearchProfile; retention: string; undated: string; words: Words };
const draftOf = (from: ScreeningSettings, profile: SearchProfile): Draft => ({
  from, profile, retention: String(profile.retentionDays), undated: String(profile.undatedLimit), words: wordsOf(profile),
});

/**
 * Settings → 抓取设置: what is collected (China and the US, every level, technical roles) and kept.
 * Which jobs are shown (countries, levels, categories, experience) is the homepage filter.
 */
export default function SearchProfileSettings({ syncing }: { syncing: boolean }) {
  const { t } = useLanguage();
  const [version, setVersion] = useState(0);
  const { data, error: loadError, loading } = useApi<Loaded>("/api/ai/screening", version);
  // Draft: adopt the loaded settings once per load, then edit locally.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  if (data && draft?.from !== data.settings) setDraft(draftOf(data.settings, data.settings.profile));
  if (!data || !draft) return <section className="rounded-2xl border border-radar-border bg-white/80 p-5">
    {loadError ? <><p role="alert" className="text-sm text-red-700">{t(loadError)}</p><button className="icon-button mt-3" onClick={() => setVersion(v => v + 1)}>{t("重新读取设置")}</button></>
      : <p role="status" className="text-sm text-radar-muted">{loading ? t("读取设置中…") : ""}</p>}
  </section>;

  const saved = data.settings.profile, profile = draft.profile;
  const edit = (changes: Partial<Draft>) => { setDraft({ ...draft, ...changes }); setNotice(""); setError(""); };
  const retention = Number(draft.retention), undated = Number(draft.undated);
  const keywords = Object.fromEntries(KEYWORD_FIELDS.map(field => [field, splitWords(draft.words[field])])) as Record<KeywordField, string[]>;
  const next: SearchProfile = { ...profile, ...keywords, retentionDays: retention, undatedLimit: undated };
  const dirty = JSON.stringify(next) !== JSON.stringify(saved);
  const firstRoundChanged = JSON.stringify(coarseFor(next)) !== JSON.stringify(coarseFor(saved));

  async function save(event: FormEvent) {
    event.preventDefault();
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
  const keywordCount = KEYWORD_FIELDS.reduce((n, field) => n + keywords[field].length, 0);
  return <form onSubmit={save} aria-label={t("抓取设置")} className="space-y-5">
    <div className="text-sm leading-6 text-radar-muted">
      <p>{t("抓取范围固定为中国和美国的所有级别技术岗位。本地先免费排除确定无关的职位，再由 AI 给每个职位标注级别、方向、技术栈、要求经验和身份要求。")}</p>
      <p className="mt-1">{t("要看哪些国家、级别和方向，在首页的筛选里设置，并可“保存为默认”。")} <a href="/" className="font-medium text-radar-strong underline underline-offset-2">{t("去首页设置显示范围 →")}</a></p>
    </div>
    <fieldset disabled={saving} className="min-w-0 space-y-5">
      <section className="rounded-2xl border border-radar-border bg-white/80 p-5">
        <h2 className="font-semibold text-radar-strong">{t("本地初筛")}</h2>
        <label className={`${box} mt-3`}><input type="checkbox" className="mt-1 accent-radar-strong" checked={profile.technicalOnly} onChange={e => edit({ profile: { ...profile, technicalOnly: e.target.checked } })} />
          <span>{t("只抓 CS 相关职位：排除明确非技术岗位，以及找不到软件、数据、量化等技术职责线索的职位")}</span></label>
        <p className="mt-1 text-xs leading-6 text-radar-muted">{t("工作地点明确在中国和美国以外、或没有 JD 的职位始终排除。关闭此项后，这类职位会交给 AI 判断，AI 用量会明显增加。")}</p>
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
        {firstRoundChanged && <li>{t("本地初筛条件改变：之后抓到的职位按新条件预筛。")}</li>}
        {firstRoundChanged && <li>{t("旧的 AI 判断缓存不再适用：之后抓到的职位会按新设置重新审核，会产生模型费用。已入库的职位不会删除。")}</li>}
        {retention < saved.retentionDays && <li>{t("保留期缩短到 {0} 天：下次同步会删除更早的职位。", retention)}</li>}
        {retention > saved.retentionDays && <li>{t("保留期延长到 {0} 天：已删除的职位不会恢复，之后抓到的职位保留更久。", retention)}</li>}
        {undated !== saved.undatedLimit && <li>{t("每个来源无日期职位上限改为 {0} 条。", undated)}</li>}
      </ul>
    </section>}

    <div className="flex flex-wrap items-center gap-3">
      <button type="submit" disabled={saving || !dirty} className="sync-button">{saving ? t("保存中…") : t("保存抓取设置")}</button>
      <button type="button" className="icon-button" disabled={saving} onClick={() => { setDraft(draftOf(draft.from, data.defaults.profile)); setNotice("已恢复默认草稿，点击保存后生效。"); }}>{t("恢复默认")}</button>
      {syncing && <span className="text-xs text-radar-muted">{t("当前同步继续使用启动时的设置；本次保存从下一次同步生效。")}</span>}
    </div>
    {notice && <p role="status" className="text-sm text-radar-strong">{t(notice)}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{t(error)}{/已在其他页面更新/.test(error) && <button type="button" className="icon-button ml-3 !py-1" onClick={() => { setError(""); setVersion(v => v + 1); }}>{t("重新读取设置")}</button>}</p>}
  </form>;
}
