"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Search, Tags, X } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import type { TechTag } from "@/shared/lib/tech-tags";

export type TagFacet = TechTag & { count: number };

/** A clickable technology tag; `active` marks one that is already filtering. */
export function TagChip({ tag, active = false, onSelect }: { tag: TechTag; active?: boolean; onSelect: (tag: TechTag) => void }) {
  const { t } = useLanguage();
  return <button type="button" onClick={() => onSelect(tag)} aria-pressed={active}
    title={active ? t("已按 {0} 筛选", tag.label) : t("按 {0} 筛选", tag.label)}
    className={`tag cursor-pointer transition hover:!border-radar-blue hover:!text-radar-blue ${active ? "!border-radar-blue !bg-radar-hover !text-radar-strong" : ""}`}>{tag.label}</button>;
}

/**
 * Selected tags (all must match) plus a searchable list of available tags with counts.
 */
export function TagFilter({ selected, facets, onChange }: { selected: TechTag[]; facets: TagFacet[]; onChange: (tags: TechTag[]) => void }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const chosen = new Set(selected.map(tag => tag.key));
  const visible = facets.filter(tag => !chosen.has(tag.key) && tag.label.toLowerCase().includes(search.trim().toLowerCase()));
  return <div ref={root} className="relative flex flex-wrap items-center gap-2">
    <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open} className="icon-button">
      <Tags size={15} />{t("技术栈")}{selected.length > 0 && <span className="rounded-full bg-radar-blue px-1.5 text-[11px] text-white">{selected.length}</span>}<ChevronDown size={14} />
    </button>
    {selected.map(tag => <span key={tag.key} className="tag !border-radar-blue !bg-radar-hover !text-radar-strong">{tag.label}
      <button type="button" onClick={() => onChange(selected.filter(item => item.key !== tag.key))} aria-label={t("移除技术栈筛选 {0}", tag.label)} className="ml-1"><X size={12} /></button></span>)}
    {selected.length > 1 && <span className="text-xs text-radar-subtle">{t("需同时满足")}</span>}
    {selected.length > 0 && <button type="button" onClick={() => onChange([])} className="text-xs text-radar-accent-ink underline-offset-4 hover:underline">{t("清除")}</button>}
    {open && <div className="absolute left-0 top-full z-30 mt-2 w-72 rounded-xl border border-radar-line bg-white p-3 shadow-lg">
      <label className="filter-field"><Search size={15} /><input autoFocus aria-label={t("搜索技术栈")} value={search} onChange={event => setSearch(event.target.value)} placeholder={t("搜索技术栈…")} /></label>
      <ul className="mt-2 max-h-64 overflow-y-auto">
        {visible.map(tag => <li key={tag.key}><button type="button" onClick={() => { onChange([...selected, tag]); setSearch(""); }}
          className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm hover:bg-radar-tint">
          <span>{tag.label}</span><span className="tabular-nums text-xs text-radar-subtle">{tag.count}</span></button></li>)}
        {!visible.length && <li className="px-2 py-3 text-xs text-radar-subtle">{t("没有可选的技术栈")}</li>}
      </ul>
    </div>}
  </div>;
}

/** Comma-separated keys for the `tags` query parameter. */
export const tagParam = (tags: TechTag[]) => tags.map(tag => tag.key).join(",");
