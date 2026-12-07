"use client";

import { Radar } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import { navItems, type View } from "./nav";

export function Directory({ view, mobile = false, badges = {} }: { view: View; mobile?: boolean; badges?: Partial<Record<View, number>> }) {
  const { t } = useLanguage();
  const links = navItems.map(item => ({ view: item.view, href: item.href, label: t(item.label), icon: <item.icon size={18} /> }));
  return <aside className={mobile ? "border-b border-radar-line bg-radar-tint px-3 py-2 md:hidden" : "fixed inset-y-0 left-0 z-40 hidden w-[208px] flex-col border-r border-radar-line bg-radar-tint p-5 md:flex"}>
    {!mobile && <><a href="/" className="mb-10 mt-2 flex items-center gap-2 font-semibold text-radar-blue"><Radar size={24} />{t("求职雷达")}</a><p className="eyebrow mb-4">{t("工作空间")}</p></>}
    {/* Native links avoid the local Vinext client router's failing navigation callback. */}
    <nav aria-label={t("主目录")} className={mobile ? "grid grid-cols-4 gap-1" : "space-y-2"}>{links.map(link => <a key={link.view} href={link.href} aria-current={view === link.view ? "page" : undefined} className={`flex min-w-0 rounded-xl text-sm transition ${mobile ? "flex-col items-center justify-center gap-1 px-1 py-2 text-center text-xs [overflow-wrap:anywhere]" : "items-center gap-2 px-3 py-3"} ${view === link.view ? "bg-radar-blue font-semibold text-white shadow-sm" : "text-radar-muted hover:bg-white"}`}>{link.icon}<span>{link.label}</span>{!!badges[link.view] && <span aria-label={t("{0} 条需要跟进", badges[link.view] ?? 0)} className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${view === link.view ? "bg-white/25 text-white" : "bg-[#f3e2b3] text-[#6b572c]"} ${mobile ? "" : "ml-auto"}`}>{badges[link.view]}</span>}</a>)}</nav>
    {!mobile && <div className="mt-auto rounded-2xl border border-radar-line bg-white/70 p-4 text-xs leading-6 text-radar-muted">{t("每天的新机会")}<br /><strong className="text-radar-strong">{t("已知日期抓当天")}<br />{t("未知日期比较列表快照")}</strong><br />{t("保留 7 天 · 纽约日期")}</div>}
  </aside>;
}
