import { AsyncLocalStorage } from "node:async_hooks";
import { DEFAULT_SCREENING, type ScreeningRules } from "../domain/defaults";
import { coarseFor, DEFAULT_PROFILE } from "../domain/profile";
import { systemPrompt } from "../domain/prompt";
import { DEFAULT_CRAWL_FILTERS, withCrawlFilters } from "@/modules/crawling";
const settings = new AsyncLocalStorage<ScreeningRules>();
export const currentScreeningRules = () => settings.getStore() ?? DEFAULT_SCREENING;
export const currentProfile = () => currentScreeningRules().profile ?? DEFAULT_PROFILE;

/** Stored settings as a sync applies them: the local first round derived from the crawl settings. */
export function effectiveRules(rules: ScreeningRules): ScreeningRules {
  const profile = rules.profile ?? DEFAULT_PROFILE;
  return { coarse: coarseFor(profile), aiPrompt: rules.aiPrompt, profile };
}

// Screening rules also configure crawl-time filters (crawling never reads screening settings).
export function withScreeningRules<T>(rules: ScreeningRules, fn: () => T): T {
  const profile = rules.profile ?? DEFAULT_PROFILE;
  return settings.run(rules, () => withCrawlFilters({
    rejectForeignLocations: rules.coarse?.rejectForeignLocations ?? DEFAULT_CRAWL_FILTERS.rejectForeignLocations, undatedLimit: profile.undatedLimit, retentionDays: profile.retentionDays,
  }, fn));
}

/**
 * What changes AI decisions: the full system prompt and the local rules. "" for the defaults.
 * The homepage filters (countries, levels, categories) are not part of it, so changing them
 * never invalidates a cached decision.
 */
export function screeningIdentity(rules: ScreeningRules) {
  const values = (r: ScreeningRules) => JSON.stringify([systemPrompt(r.aiPrompt), ...Object.keys(DEFAULT_SCREENING.coarse).map(k => r.coarse[k as keyof typeof r.coarse])]);
  const value = values(rules);
  return value === values(DEFAULT_SCREENING) ? "" : value;
}
