import type { Translate } from "@/shared/i18n/translate";
import type { WorkdayRateLimit } from "@/modules/crawling/index";

export function workdayCooldownText(t: Translate, locale: string, cooldown: WorkdayRateLimit) {
  const next = cooldown.retryAt === null ? t("下轮同步再试") : t("最早于 {0} 后的同步重试",
    new Date(cooldown.retryAt).toLocaleString(locale, { timeZone: "America/New_York", timeZoneName: "short" }));
  return t("Retry-After {0} · {1}", cooldown.retryAfter ?? t("未提供"), next);
}
