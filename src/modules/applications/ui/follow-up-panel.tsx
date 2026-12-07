"use client";

import { useEffect, useState } from "react";
import { BellRing, ChevronDown, ChevronUp } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import { applicationStatuses, type ApplicationStatus } from "@/modules/applications/domain/types";
import type { FollowUpReason } from "@/modules/applications/domain/follow-up";

type Item = { id: number; company: string; title: string; status: ApplicationStatus; reason: FollowUpReason; days: number };

const reasonText: Record<FollowUpReason, string> = {
  not_applied: "收藏 {0} 天还没投递",
  no_response: "{0} 天没有进展，可以发一封跟进邮件",
  near_ghost: "投递已 {0} 天，快要算作没回音了",
  after_interview: "面试后 {0} 天没有消息，可以询问结果",
};

/** "Needs follow-up" list at the top of the applications page. */
export function FollowUpPanel({ refreshKey, onOpen, onChanged }: { refreshKey: number; onOpen: (id: number) => void; onChanged?: () => void }) {
  const { t } = useLanguage();
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/applications/follow-ups", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json() as { followUps?: Item[]; error?: string };
        if (!response.ok) throw new Error(data.error || "跟进列表读取失败");
        setItems(data.followUps ?? []); setError("");
      })
      .catch(failure => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "跟进列表读取失败"); });
    return () => controller.abort();
  }, [refreshKey, reload]);

  async function snooze(id: number, days: number) {
    try {
      const response = await fetch(`/api/applications/${id}/snooze`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ days }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "设置提醒失败");
      setReload(n => n + 1); onChanged?.();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "设置提醒失败"); }
  }

  if (error) return <p role="alert" className="mt-5 text-sm text-red-700">{t(error)}</p>;
  if (!items?.length) return null;
  const shown = expanded ? items : items.slice(0, 3);
  return <section aria-label={t("需要跟进")} className="mt-5 rounded-2xl border border-[#e8d5a8] bg-[#fdf8ec] p-4">
    <h2 className="flex items-center gap-2 font-semibold text-[#6b572c]"><BellRing size={17} />{t("需要跟进（{0}）", items.length)}</h2>
    <ul className="mt-3 divide-y divide-[#efe3c4]">
      {shown.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
        <button type="button" onClick={() => onOpen(item.id)} className="min-w-0 flex-1 text-left" aria-label={t("打开 {0} 的申请记录", item.title)}>
          <p className="truncate text-sm font-medium text-radar-ink">{item.company} · {item.title}</p>
          <p className="mt-0.5 text-xs text-[#6b572c]">{t(applicationStatuses[item.status])} · {t(reasonText[item.reason], item.days)}</p>
        </button>
        <div className="flex shrink-0 gap-2 text-xs">
          <button type="button" onClick={() => snooze(item.id, 3)} className="icon-button !py-1">{t("3 天后提醒")}</button>
          <button type="button" onClick={() => snooze(item.id, 7)} className="icon-button !py-1">{t("7 天后提醒")}</button>
        </div>
      </li>)}
    </ul>
    {items.length > 3 && <button type="button" onClick={() => setExpanded(value => !value)} className="mt-2 flex items-center gap-1 text-xs text-[#6b572c]">
      {expanded ? <><ChevronUp size={14} />{t("收起")}</> : <><ChevronDown size={14} />{t("查看全部 {0} 条", items.length)}</>}
    </button>}
  </section>;
}
