"use client";

import { usePathname } from "next/navigation";
import { useLanguage } from "@/shared/i18n/language-provider";
import { settingsTabs } from "../nav";

export function SettingsTabs() {
  const { t } = useLanguage();
  const pathname = usePathname();
  return <div>
    <h1 className="text-3xl font-semibold tracking-tight">{t("设置")}</h1>
    {/* Native links: the local vinext client router's navigation callback fails. */}
    <nav aria-label={t("设置分类")} className="mt-4 flex flex-wrap gap-2 border-b border-radar-line pb-3">
      {settingsTabs.map(tab => <a key={tab.href} href={tab.href} aria-current={pathname === tab.href ? "page" : undefined}
        className={pathname === tab.href ? "sync-button" : "icon-button"}>{t(tab.label)}</a>)}
    </nav>
  </div>;
}
