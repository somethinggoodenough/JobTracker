import { ClipboardList, Compass, FileText, Settings, type LucideIcon } from "lucide-react";

export type View = "jobs" | "applications" | "resumes" | "settings";

/** Main navigation. To add a page: create (dashboard)/<name>/page.tsx and add it here. */
export const navItems: { view: View; href: string; label: string; icon: LucideIcon }[] = [
  { view: "jobs", href: "/", label: "发现职位", icon: Compass },
  { view: "applications", href: "/applications", label: "申请", icon: ClipboardList },
  { view: "resumes", href: "/resumes", label: "简历", icon: FileText },
  { view: "settings", href: "/settings/sources", label: "设置", icon: Settings },
];

/** Settings sub-pages (tabs on /settings/*). */
export const settingsTabs: { href: string; label: string }[] = [
  { href: "/settings/sources", label: "招聘来源" },
  { href: "/settings/profile", label: "求职偏好" },
  { href: "/settings/screening", label: "筛选与 AI" },
  { href: "/settings/runs", label: "同步记录" },
];

export function viewForPath(pathname: string | null): View {
  if (pathname?.startsWith("/settings")) return "settings";
  const match = navItems.find(item => item.href !== "/" && !item.href.startsWith("/settings") && pathname?.startsWith(item.href));
  return match?.view ?? "jobs";
}
