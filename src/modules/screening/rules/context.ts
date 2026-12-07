import { AsyncLocalStorage } from "node:async_hooks";
import { DEFAULT_SCREENING, type ScreeningRules } from "../domain/defaults";
import { DEFAULT_PROFILE, effectiveCoarse, profileScope } from "../domain/profile";
import { renderPrompt } from "../domain/prompt";
import { DEFAULT_CRAWL_FILTERS, withCrawlFilters } from "@/modules/crawling";
const settings = new AsyncLocalStorage<ScreeningRules>();
export const currentScreeningRules = () => settings.getStore() ?? DEFAULT_SCREENING;
export const currentProfile = () => currentScreeningRules().profile ?? DEFAULT_PROFILE;

/** Stored settings as a sync applies them: coarse rules adjusted for the profile's levels. */
export function effectiveRules(rules: ScreeningRules): ScreeningRules {
  const profile = rules.profile ?? DEFAULT_PROFILE;
  return { coarse: effectiveCoarse(rules.coarse, profile), aiPrompt: rules.aiPrompt, profile };
}

// Screening rules also configure crawl-time filters (crawling never reads screening settings).
export function withScreeningRules<T>(rules: ScreeningRules, fn: () => T): T {
  const profile = rules.profile ?? DEFAULT_PROFILE;
  return settings.run(rules, () => withCrawlFilters({
    rejectForeignLocations: rules.coarse?.rejectForeignLocations ?? DEFAULT_CRAWL_FILTERS.rejectForeignLocations, undatedLimit: profile.undatedLimit, retentionDays: profile.retentionDays,
  }, fn));
}

/** What changes AI decisions: the rendered prompt, coarse rules and the profile scope. "" for the defaults. */
export function screeningIdentity(rules: ScreeningRules) {
  const values = (r: ScreeningRules) => {
    const profile = r.profile ?? DEFAULT_PROFILE, scope = profileScope(profile);
    return JSON.stringify([renderPrompt(r.aiPrompt, profile), ...Object.keys(DEFAULT_SCREENING.coarse).map(k => r.coarse[k as keyof typeof r.coarse]), ...(scope ? [scope] : [])]);
  };
  const value = values(rules);
  return value === values(DEFAULT_SCREENING) ? "" : value;
}
