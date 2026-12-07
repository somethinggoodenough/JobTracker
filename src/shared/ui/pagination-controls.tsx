"use client";

import { useState } from "react";
import { useLanguage } from "@/shared/i18n/language-provider";

export type Pages = { page: number; pageSize: number; total: number; totalPages: number };

export function PaginationControls({ pages, disabled = false, onChange }: { pages: Pages; disabled?: boolean; onChange: (page: number) => void }) {
  const { t } = useLanguage();
  // The typed page number belongs to the page it was typed on; a new page resets it.
  const [draft, setDraft] = useState({ page: pages.page, value: String(pages.page) });
  const jump = draft.page === pages.page ? draft.value : String(pages.page);
  const setJump = (value: string) => setDraft({ page: pages.page, value });
  const numbers = [...new Set([1, pages.totalPages, ...Array.from({ length: 5 }, (_, i) => pages.page + i - 2)])].filter(n => n >= 1 && n <= pages.totalPages).sort((a,b)=>a-b);
  return <nav aria-label={t("分页")} className="my-4 flex flex-wrap items-center gap-2 rounded-xl border border-radar-line bg-white p-3 text-sm">
    <button className="icon-button" disabled={disabled || pages.page <= 1} onClick={() => onChange(pages.page-1)}>{t("上一页")}</button>
    {numbers.map((n,i) => <span key={n} className="flex items-center gap-2">{i>0 && n>numbers[i-1]+1 && <span className="text-radar-faint">…</span>}<button aria-label={t("前往第 {0} 页", n)} aria-current={n===pages.page ? "page" : undefined} disabled={disabled} onClick={() => onChange(n)} className={`grid size-9 place-items-center rounded-lg ${n===pages.page ? "bg-radar-blue font-semibold text-white" : "hover:bg-radar-tint"}`}>{n}</button></span>)}
    <button className="icon-button" disabled={disabled || pages.page >= pages.totalPages} onClick={() => onChange(pages.page+1)}>{t("下一页")}</button>
    <form className="ml-auto flex items-center gap-2" onSubmit={e=>{ e.preventDefault(); const n=Number(jump); if(Number.isSafeInteger(n)&&n>=1&&n<=pages.totalPages)onChange(n); }}><label className="text-xs text-radar-subtle">{t("跳转页码")} <input aria-label={t("跳转页码")} className="mx-1 w-16 rounded-lg border border-radar-line px-2 py-2 text-center" type="number" min={1} max={pages.totalPages} value={jump} onChange={e=>setJump(e.target.value)} /></label><button disabled={disabled} className="icon-button">{t("跳转")}</button></form>
  </nav>;
}
