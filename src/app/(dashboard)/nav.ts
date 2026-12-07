import { ClipboardList, Clock3, FileText, Globe2, Layers3, type LucideIcon } from "lucide-react";

export type View = "jobs" | "applications" | "resumes" | "sources" | "runs";

/** Left/top navigation. To add a page: create (dashboard)/<name>/page.tsx and add it here. */
export const navItems: { view: View; href: string; label: string; icon: LucideIcon }[] = [
  { view: "jobs", href: "/", label: "全部职位", icon: Layers3 },
  { view: "applications", href: "/applications", label: "申请职位状态", icon: ClipboardList },
  { view: "resumes", href: "/resumes", label: "简历管理", icon: FileText },
  { view: "sources", href: "/sources", label: "招聘来源", icon: Globe2 },
  { view: "runs", href: "/runs", label: "同步记录", icon: Clock3 },
];

export function viewForPath(pathname: string | null): View {
  const match = navItems.find(item => item.href !== "/" && pathname?.startsWith(item.href));
  return match?.view ?? "jobs";
}
