"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "@/shared/i18n/language-provider";
import type { DailyBudget } from "./ai-budget-settings";

const DEFAULT_WINDOWS = "01:00-04:00, 06:00-10:00";
const windowsText = (windows: string[]) => windows.join(", ");

/** Review the queue only outside DeepSeek peak hours (crawling continues), and the peak windows. */
export default function OffPeakSettings({ budget, onSaveStart, onSaved }: { budget: DailyBudget; onSaveStart: () => void; onSaved: (budget: DailyBudget) => void }) {
  const { t, locale } = useLanguage();
  const [enabled, setEnabled] = useState(budget.offPeakOnly), [windows, setWindows] = useState(windowsText(budget.peakWindows));
  const [saving, setSaving] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current) { setEnabled(budget.offPeakOnly); setWindows(windowsText(budget.peakWindows)); }
  }, [budget.offPeakOnly, budget.peakWindows]);
  function changed() { dirty.current = true; setNotice(""); setError(""); }
  async function save(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    const peakWindows = windows.split(/[,，;；\s]+/).map(item => item.trim()).filter(Boolean);
    setSaving(true); onSaveStart();
    try {
      const response = await fetch("/api/ai/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ offPeakOnly: enabled, peakWindows }) });
      const data = await response.json() as { dailyBudget?: DailyBudget; error?: string };
      if (!response.ok || !data.dailyBudget) throw new Error(data.error || "保存失败，请重试");
      dirty.current = false; onSaved(data.dailyBudget);
      setEnabled(data.dailyBudget.offPeakOnly); setWindows(windowsText(data.dailyBudget.peakWindows));
      setNotice("已保存，从下一次审核开始生效。");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "保存失败，请重试"); }
    finally { setSaving(false); }
  }
  const time = (iso: string) => new Date(iso).toLocaleString(locale, { timeZone: "America/New_York", hour12: false, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return <form onSubmit={save} className="mt-4 rounded-xl border border-radar-border bg-white/80 p-4" aria-label={t("错峰审核设置")}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-radar-strong">
        <input id="off-peak-only" type="checkbox" checked={enabled} disabled={saving} onChange={event => { changed(); setEnabled(event.target.checked); }} className="accent-radar-strong" />{t("只在 DeepSeek 低谷时段审核（约半价）")}</label>
      <span role="status" className={`rounded-full px-2 py-0.5 text-xs ${budget.peakNow ? "bg-amber-100 text-amber-900" : "bg-emerald-50 text-emerald-800"}`}>
        {budget.peakNow ? t("现在：高峰时段，{0} 起为低谷", time(budget.offPeakAt)) : budget.nextPeakAt ? t("现在：低谷时段，下一个高峰 {0}", time(budget.nextPeakAt)) : t("现在：低谷时段")}</span>
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <label htmlFor="peak-windows" className="text-xs text-radar-muted">{t("高峰时段（UTC，周一至周五）")}</label>
      <input id="peak-windows" value={windows} disabled={saving} placeholder={DEFAULT_WINDOWS} onChange={event => { changed(); setWindows(event.target.value); }} className="source-input w-56 text-sm" />
      <button type="button" disabled={saving} className="text-xs text-radar-accent-ink hover:underline" onClick={() => { changed(); setWindows(DEFAULT_WINDOWS); }}>{t("恢复默认时段")}</button>
      <button type="submit" disabled={saving} className="sync-button">{saving ? t("保存中…") : t("保存")}</button>
    </div>
    <p className="mt-2 text-xs leading-6 text-radar-muted">{t("开启后，高峰时段的同步照常抓取和本地初筛，需要 AI 的候选先排队，进入低谷后的下一次同步再审核；周末全天为低谷。默认时段对应北京时间 9:00–12:00 和 14:00–18:00，来自第三方报道，请以 DeepSeek 官方定价页为准。也可以在上方“立即审核”按高峰价处理。")}</p>
    {notice && <p role="status" className="mt-2 text-xs text-radar-strong">{t(notice)}</p>}
    {error && <p role="alert" className="mt-2 text-xs text-red-700">{t(error)}</p>}
  </form>;
}
