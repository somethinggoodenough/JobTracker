import type { Translate } from "@/shared/i18n/translate";

export function relativeTime(t: Translate, date?: string) {
  if (!date) return t("尚未同步");
  const hours = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 3_600_000));
  if (hours < 1) return t("刚刚");
  if (hours < 24) return t("{0} 小时前", hours);
  return t("{0} 天前", Math.floor(hours / 24));
}
