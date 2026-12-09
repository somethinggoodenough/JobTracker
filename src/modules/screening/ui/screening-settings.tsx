"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ScreeningRules } from "@/modules/screening/domain/defaults";
import { useLanguage } from "@/shared/i18n/language-provider";
import type { ScreeningSettings } from "@/modules/screening";
import { coarseFor, type SearchProfile } from "@/modules/screening/domain/profile";
import { FIXED_RULES } from "@/modules/screening/domain/prompt";
import type { Translate } from "@/shared/i18n/translate";

const PROMPT_MAX = 16000;
export type RuleAuditSummary = { days: number; rules: { rule: string; audited: number; relevant: number }[]; pending: number;
  examples: { rule: string; title: string; reason: string | null; day: string }[] };
const RULE_LABELS: Record<string, string> = {
  foreign_location: "地点明确在中美以外", non_technical: "明确非技术岗位", no_technical_signal: "找不到技术职责线索",
  excluded_keyword: "包含排除关键词", required_keyword: "不含必须关键词",
};

/** The local first round as the crawl settings set it, in plain words. */
export function firstRoundSummary(t: Translate, profile: SearchProfile): string[] {
  const coarse = coarseFor(profile);
  const lines = [t("工作地点明确在中国和美国以外的职位")];
  if (coarse.requireTechnicalSignals) lines.push(t("明确非技术、或找不到技术职责线索的职位"));
  if (coarse.excludedKeywords.length) lines.push(t("包含排除关键词（{0}）的职位", coarse.excludedKeywords.join(", ")));
  if (coarse.requiredKeywords.length) lines.push(t("不含任一必需关键词（{0}）的职位", coarse.requiredKeywords.join(", ")));
  lines.push(t("没有 JD 的职位"));
  return lines;
}

/** 筛选与 AI → round one (summary + rule audit) and round two (the AI role guidance). */
export default function ScreeningSettingsEditor({ active, audits }: { active: boolean; audits: RuleAuditSummary | null }) {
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
  const auditRows = audits?.rules ?? [];
  return <>
    <section aria-label={t("第一轮：本地初筛")} className="mt-4 rounded-xl border border-radar-border bg-white/80 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-radar-strong">{t("第一轮：本地初筛（免费，只排除确定无关的职位）")}</h3>
        <a href="/settings/profile" className="text-xs font-medium text-radar-strong underline underline-offset-2">{t("在抓取设置中修改 →")}</a>
      </div>
      {settings ? <>
        <p className="mt-1 text-xs leading-6 text-radar-muted">{t("进入 AI 前先排除：")}</p>
        <ul className="list-disc pl-5 text-xs leading-6 text-radar-muted">{firstRoundSummary(t, settings.profile).map(line => <li key={line}>{line}</li>)}</ul>
        <p className="mt-1 text-xs leading-6 text-radar-muted">{t("级别、经验年限和方向不在本地排除，由 AI 标注后在首页筛选。")}</p>
      </> : loading && <p role="status" className="mt-1 text-xs text-radar-muted">{t("读取设置中…")}</p>}
      <div className="mt-3 border-t border-radar-border pt-2" aria-label={t("本地规则抽样检查")} role="region">
        <h4 className="text-xs font-medium text-radar-strong">{t("抽样检查（近 {0} 天）", audits?.days ?? 30)}</h4>
        <p className="text-xs leading-6 text-radar-muted">{t("每天从本地排除的职位里抽几条（最多 6 条）交给 AI 打标签，不入库，只统计 AI 认为其实相关的比例，用来判断本地规则是否误排除。")}</p>
        {auditRows.length ? <ul className="mt-1 space-y-0.5 text-xs text-radar-muted">{auditRows.map(row => <li key={row.rule}>
          {t(RULE_LABELS[row.rule] ?? row.rule)}：{t("AI 认为相关 {0} / {1}", row.relevant, row.audited)}{row.audited < 5 && <span className="text-radar-faint">{t("（样本不足）")}</span>}</li>)}</ul>
          : <p className="text-xs text-radar-faint">{t("还没有检查结果。")}</p>}
        {!!audits?.pending && <p className="text-xs text-radar-faint">{t("{0} 条样本等待下一次低谷时段的同步检查。", audits.pending)}</p>}
        {!!audits?.examples.length && <details className="mt-1 text-xs text-radar-muted"><summary className="cursor-pointer">{t("AI 认为相关的例子")}</summary>
          <ul className="mt-1 list-disc pl-5">{audits.examples.map((example, index) => <li key={index}>{t(RULE_LABELS[example.rule] ?? example.rule)} · {example.title}{example.reason ? ` — ${example.reason}` : ""}</li>)}</ul></details>}
      </div>
    </section>
    <div className="mt-4 rounded-xl border border-radar-border bg-white/80">
      <button type="button" aria-expanded={open} aria-controls="screening-settings-editor" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium text-radar-strong">
        <span>{t("第二轮：AI 判断说明")}</span><span aria-hidden="true">{open ? t("收起 −") : t("编辑 ＋")}</span>
      </button>
      {open && <div id="screening-settings-editor" className="border-t border-radar-border p-4">
        {loading ? <p role="status" className="text-sm text-radar-muted">{t("读取设置中…")}</p> : settings ? <form onSubmit={save} aria-label={t("AI Prompt 设置")}>
          <fieldset disabled={saving} className="min-w-0">
            <label htmlFor="screening-ai-prompt" className="block text-sm font-semibold text-radar-strong">{t("哪些工作算相关技术岗位")}</label>
            <p className="mt-1 text-xs leading-6 text-radar-muted">{t("这段说明插在固定规则中间，只影响“岗位是否相关、归到哪个方向”。级别、地点、经验年限、身份要求、技术栈和输出格式由固定规则决定，不能在这里修改。")}</p>
            <textarea id="screening-ai-prompt" value={prompt} onChange={e => { changed(); setPrompt(e.target.value); }} rows={14} maxLength={PROMPT_MAX} spellCheck={false} className="source-input mt-2 w-full resize-y font-mono text-xs leading-6" />
            <p className="mt-1 text-xs leading-6 text-radar-muted">{prompt.length} {t("/ 16000 字符。修改后不会复用旧说明下的筛选缓存。")}</p>
            <details className="mt-2 text-xs text-radar-muted"><summary className="cursor-pointer text-radar-strong">{t("查看固定规则（只读）")}</summary>
              <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg bg-radar-soft p-3 font-mono text-[11px] leading-5">{FIXED_RULES.before}{"\nROLE GUIDANCE: …\n"}{FIXED_RULES.after}</pre></details>
            <div className="mt-4 flex flex-wrap gap-3"><button type="submit" disabled={saving || !dirty} className="sync-button">{saving ? t("保存中…") : t("保存说明")}</button><button type="button" className="source-input text-sm" onClick={() => { if (defaults) { setPrompt(defaults.aiPrompt); changed(); setNotice("已恢复默认草稿，点击保存后生效。"); } }}>{t("恢复默认")}</button><button type="button" className="source-input text-sm" onClick={() => setReload(r => r + 1)}>{t("重新加载已保存设置")}</button></div>
          </fieldset>
          {active && <p className="mt-2 text-xs text-radar-muted">{t("当前同步继续使用启动时的设置；本次保存从下一次同步生效。")}</p>}
          {notice && <p role="status" className="mt-3 text-xs leading-6 text-radar-strong">{t(notice)}</p>}
        </form> : <button onClick={() => setReload(r => r + 1)} className="source-input text-sm">{t("重新读取设置")}</button>}
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{t(error)}</p>}
      </div>}
    </div>
  </>;
}
