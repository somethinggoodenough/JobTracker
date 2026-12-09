"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ScreeningRules } from "@/modules/screening/domain/defaults";
import { useLanguage } from "@/shared/i18n/language-provider";
import type { ScreeningSettings } from "@/modules/screening";
import { careerLevels } from "@/modules/screening/domain/classification";
import { coarseFor, profileCountries, type SearchProfile } from "@/modules/screening/domain/profile";
import type { Translate } from "@/shared/i18n/translate";

const PROMPT_MAX = 16000;

/** The local first round as the profile sets it, in plain words. */
export function firstRoundSummary(t: Translate, profile: SearchProfile): string[] {
  const coarse = coarseFor(profile);
  const lines = [t("工作地点明确在{0}以外的职位", profile.countries.map(code => t(profileCountries[code])).join(" / "))];
  if (coarse.rejectSeniorTitles) lines.push(t("Senior / Staff / 管理岗位标题"));
  if (coarse.maxRequiredYears !== null) lines.push(t("明确要求超过 {0} 年工作经验的职位", coarse.maxRequiredYears));
  if (coarse.requireEarlyCareerSignals) lines.push(t("没有 {0} 线索的职位", profile.careerLevels.map(level => t(careerLevels[level])).join(" / ")));
  if (coarse.requireTechnicalSignals) lines.push(t("明确非技术、或找不到技术职责线索的职位"));
  if (coarse.excludedKeywords.length) lines.push(t("包含排除关键词（{0}）的职位", coarse.excludedKeywords.join(", ")));
  if (coarse.requiredKeywords.length) lines.push(t("不含任一必需关键词（{0}）的职位", coarse.requiredKeywords.join(", ")));
  return lines;
}

/** 筛选与 AI → the AI prompt (round two). Round one is the search profile and is only summarized here. */
export default function ScreeningSettingsEditor({ active }: { active: boolean }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false), [loading, setLoading] = useState(false), [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<ScreeningSettings | null>(null), [defaults, setDefaults] = useState<ScreeningRules | null>(null);
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [dirty, setDirty] = useState(false);
  const [reload, setReload] = useState(0);
  const loadedRevision = useRef(-1);
  useEffect(() => {
    if (loadedRevision.current === reload) return;
    let cancelled = false;
    setLoading(true); setError("");
    fetch("/api/ai/screening", { cache: "no-store" }).then(async response => {
      const data = await response.json() as { settings?: ScreeningSettings; defaults?: ScreeningRules; error?: string };
      if (!response.ok || !data.settings || !data.defaults) throw new Error(data.error || "无法读取筛选设置");
      if (!cancelled) { loadedRevision.current = reload; setSettings(data.settings); setDefaults(data.defaults); setPrompt(data.settings.aiPrompt); setDirty(false); setNotice(""); }
    }).catch(e => { if (!cancelled) setError(e.message || "读取失败，请重试"); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [reload]);
  function changed() { setDirty(true); setNotice(""); setError(""); }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!settings) return;
    if (!prompt.trim() || prompt.length > PROMPT_MAX) { setError("AI prompt 不能为空，最多 16000 字符"); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/ai/screening", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ aiPrompt: prompt, version: settings.version }) });
      const data = await response.json() as { settings?: ScreeningSettings; error?: string }; if (!response.ok || !data.settings) throw new Error(data.error || "保存失败，请重试");
      setSettings(data.settings); setPrompt(data.settings.aiPrompt); setDirty(false);
      setNotice("已保存，下次同步或队列审核使用新设置；已有职位不会立即重审，今日 AI 已用次数保持不变。");
    } catch (e) { setError(e instanceof Error ? e.message : "保存失败，请重试"); }
    finally { setSaving(false); }
  }
  return <>
    <section aria-label={t("第一轮：本地初筛")} className="mt-4 rounded-xl border border-radar-border bg-white/80 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-radar-strong">{t("第一轮：本地初筛（按求职偏好，免费）")}</h3>
        <a href="/settings/profile" className="text-xs font-medium text-radar-strong underline underline-offset-2">{t("在求职偏好中修改 →")}</a>
      </div>
      {settings ? <>
        <p className="mt-1 text-xs leading-6 text-radar-muted">{t("进入 AI 前先排除：")}</p>
        <ul className="list-disc pl-5 text-xs leading-6 text-radar-muted">{firstRoundSummary(t, settings.profile).map(line => <li key={line}>{line}</li>)}</ul>
        <p className="mt-1 text-xs leading-6 text-radar-muted">{t("第二轮由 DeepSeek 按同样的国家、级别和方向判断，并给职位打上级别、方向和技术栈标签。")}</p>
      </> : loading && <p role="status" className="mt-1 text-xs text-radar-muted">{t("读取设置中…")}</p>}
    </section>
    <div className="mt-4 rounded-xl border border-radar-border bg-white/80">
      <button type="button" aria-expanded={open} aria-controls="screening-settings-editor" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium text-radar-strong">
        <span>{t("第二轮：AI Prompt")}</span><span aria-hidden="true">{open ? t("收起 −") : t("编辑 ＋")}</span>
      </button>
      {open && <div id="screening-settings-editor" className="border-t border-radar-border p-4">
        {loading ? <p role="status" className="text-sm text-radar-muted">{t("读取设置中…")}</p> : settings ? <form onSubmit={save} aria-label={t("AI Prompt 设置")}>
          <fieldset disabled={saving} className="min-w-0">
            <label htmlFor="screening-ai-prompt" className="block text-sm font-semibold text-radar-strong">{t("DeepSeek 筛选 Prompt")}</label>
            <textarea id="screening-ai-prompt" value={prompt} onChange={e => { changed(); setPrompt(e.target.value); }} rows={14} maxLength={PROMPT_MAX} spellCheck={false} className="source-input mt-2 w-full resize-y font-mono text-xs leading-6" />
            <p className="mt-1 text-xs leading-6 text-radar-muted">{prompt.length} {t("/ 16000 字符。可调整目标方向、相关度和录取判断。支持的分类、实习/应届/初级、中美地点、JD 证据及签证标注仍由统一输出格式校验；修改 prompt 后不会复用旧 prompt 的筛选缓存。")}</p>
            <div className="mt-4 flex flex-wrap gap-3"><button type="submit" disabled={saving || !dirty} className="sync-button">{saving ? t("保存中…") : t("保存 Prompt")}</button><button type="button" className="source-input text-sm" onClick={() => { if (defaults) { setPrompt(defaults.aiPrompt); changed(); setNotice("已恢复默认草稿，点击保存后生效。"); } }}>{t("恢复默认")}</button><button type="button" className="source-input text-sm" onClick={() => setReload(r => r + 1)}>{t("重新加载已保存设置")}</button></div>
          </fieldset>
          {active && <p className="mt-2 text-xs text-radar-muted">{t("当前同步继续使用启动时的设置；本次保存从下一次同步生效。")}</p>}
          {notice && <p role="status" className="mt-3 text-xs leading-6 text-radar-strong">{t(notice)}</p>}
        </form> : <button onClick={() => setReload(r => r + 1)} className="source-input text-sm">{t("重新读取设置")}</button>}
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{t(error)}</p>}
      </div>}
    </div>
  </>;
}
