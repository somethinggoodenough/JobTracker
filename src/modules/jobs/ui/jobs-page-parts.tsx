"use client";

import type { ReactNode } from "react";
import { Plus, Radar } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";

export function Metric({ icon, value, label }: { icon: ReactNode; value: number; label: string }) {
  return <div className="flex items-center gap-3 border-r border-radar-line px-4 py-5 last:border-0 sm:px-6"><span className="hidden text-radar-subtle sm:block [&>svg]:size-[18px]">{icon}</span><div><strong className="text-2xl tracking-[-.04em]">{value}</strong><p className="text-xs text-radar-subtle">{label}</p></div></div>;
}

export function EmptyState({ hasSources, onAdd, onSync }: { hasSources: boolean; onAdd: () => void; onSync: () => void }) {
  const { t } = useLanguage();
  return <div className="rounded-3xl border border-dashed border-radar-border bg-white/60 px-6 py-20 text-center"><div className="mx-auto grid size-16 place-items-center rounded-2xl bg-radar-tint text-radar-accent-ink"><Radar size={28} /></div><h3 className="mt-5 text-xl font-semibold">{hasSources ? t("没有符合当前条件的职位") : t("添加你的第一个招聘来源")}</h3><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-radar-subtle">{hasSources ? t("试试调整搜索条件，或同步当天新发布的职位。") : t("支持 Greenhouse、Lever、Ashby，以及包含 JobPosting JSON-LD 的招聘网页。")}</p><button onClick={hasSources ? onSync : onAdd} className="mt-6 sync-button"><Plus size={16} />{hasSources ? t("立即同步") : t("添加来源")}</button></div>;
}

export function LoadingCards() { return <div className="space-y-3">{[1,2,3].map((n) => <div key={n} className="h-40 animate-pulse rounded-2xl border border-radar-line bg-white/70" />)}</div>; }
