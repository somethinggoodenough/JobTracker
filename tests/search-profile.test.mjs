import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { localD1 } from './local-d1.mjs';
import { DEFAULT_SCREENING } from '../src/modules/screening/domain/defaults.ts';
import { DEFAULT_PROFILE, parseProfile, readProfile, coarseFor, loosensLevelRules, retentionCutoff, profileScope, ProfileInputError } from '../src/modules/screening/domain/profile.ts';
import { buildResponseContract, renderPrompt, usesPlaceholders } from '../src/modules/screening/domain/prompt.ts';
import { screeningIdentity, withScreeningRules, effectiveRules } from '../src/modules/screening/rules/context.ts';
import { parseDecision, ruleRejection, rejectionBucket } from '../src/modules/screening/server/classifier.ts';
import { screeningSettings, saveScreeningSettings, searchProfile, parseScreeningInput, ScreeningInputError } from '../src/modules/screening/server/settings.ts';
import { localShortlist } from '../src/modules/screening/rules/shortlist.ts';
import { jobQuery } from '../src/modules/jobs/server/job-query.ts';
import { selectPostingRows } from '../src/modules/crawling/engine/policy.ts';
import { withCrawlFilters, currentCrawlFilters, DEFAULT_CRAWL_FILTERS } from '../src/modules/crawling/engine/filters.ts';
import { AI_POLICY } from '../src/modules/screening/domain/classification.ts';

const profile = changes => ({ ...DEFAULT_PROFILE, ...changes });
const job = { externalId: '1', company: 'Co', title: 'Backend Engineer New Grad', location: 'New York, United States', canonicalUrl: 'https://x.test/1',
  description: 'New Grad role. Build backend systems with Python. Requirements: 0-2 years experience.' };
const decision = { accepted: true, categories: ['backend_distributed'], careerLevel: 'new_grad', countries: ['US'], techStack: [{ name: 'Python', evidence: 'with Python' }],
  roleEvidence: 'Backend Engineer', levelEvidence: 'New Grad', locationEvidence: 'United States', reason: '相关应届岗位' };

test('The default profile renders exactly the prompt and contract used before profiles existed', () => {
  assert.equal(renderPrompt(DEFAULT_SCREENING.aiPrompt, DEFAULT_PROFILE), fs.readFileSync('tests/fixtures/legacy-ai-prompt.txt', 'utf8'));
  assert.equal(buildResponseContract(DEFAULT_PROFILE), fs.readFileSync('tests/fixtures/legacy-ai-contract.txt', 'utf8'));
  assert.equal(screeningIdentity(DEFAULT_SCREENING), '', 'default identity keeps existing AI caches valid');
  assert.ok(usesPlaceholders(DEFAULT_SCREENING.aiPrompt));
  assert.equal(renderPrompt('Custom prompt without placeholders', profile({ countries: ['US'] })), 'Custom prompt without placeholders');
});

test('Non-default profiles change the prompt, the contract and the cache identity; retention does not', () => {
  const usOnly = profile({ countries: ['US'], careerLevels: [], categories: ['data_science'] });
  const prompt = renderPrompt(DEFAULT_SCREENING.aiPrompt, usOnly), contract = buildResponseContract(usOnly);
  assert.match(prompt, /any level is acceptable/); assert.match(prompt, /the United States \(US\)/); assert.doesNotMatch(prompt, /China \(CN\)/);
  assert.match(prompt, /only wants these categories: data_science/);
  assert.match(contract, /countries may contain only US,/); assert.match(contract, /mid, senior/); assert.match(contract, /Accept only if at least one category is one of: data_science/);
  assert.match(buildResponseContract(profile({ careerLevels: ['internship'] })), /Accept only internship; reject other levels/);
  const rules = p => ({ ...DEFAULT_SCREENING, profile: p });
  assert.notEqual(screeningIdentity(rules(usOnly)), '');
  assert.equal(screeningIdentity(rules(profile({ retentionDays: 14, undatedLimit: 120 }))), '', 'retention and limits do not change AI decisions');
  assert.equal(profileScope(profile({ retentionDays: 3 })), '');
});

test('Profiles validate countries (CN/US only), levels, categories and ranges', () => {
  assert.deepEqual(parseProfile({ ...DEFAULT_PROFILE, countries: ['US', 'CN', 'US'] }).countries, ['CN', 'US'], 'ordered and deduplicated');
  assert.deepEqual(parseProfile({ ...DEFAULT_PROFILE, careerLevels: [] }).careerLevels, [], 'empty = any level');
  for (const bad of [{ countries: [] }, { countries: ['CA'] }, { careerLevels: ['staff'] }, { categories: [] }, { categories: ['marketing'] },
    { retentionDays: 0 }, { retentionDays: 31 }, { retentionDays: 2.5 }, { undatedLimit: -1 }, { undatedLimit: 201 }, { extra: true },
    { maxRequiredYears: -1 }, { maxRequiredYears: 2.5 }, { maxRequiredYears: 31 }, { technicalOnly: 'yes' }, { requiredKeywords: ['x'.repeat(81)] },
    { excludedKeywords: [''] }, { extraTechnicalKeywords: Array(51).fill('a') }, { requiredKeywords: 'C++' }]) {
    assert.throws(() => parseProfile({ ...DEFAULT_PROFILE, ...bad }), ProfileInputError, JSON.stringify(bad));
  }
  assert.deepEqual(readProfile(null), DEFAULT_PROFILE);
  assert.deepEqual(readProfile('{"retentionDays":10}'), profile({ retentionDays: 10 }), 'missing fields come from the defaults');
  assert.deepEqual(readProfile('{"countries":["CA"]}'), DEFAULT_PROFILE, 'invalid stored JSON falls back');
  assert.deepEqual(parseProfile({ ...DEFAULT_PROFILE, requiredKeywords: [' C++ ', 'C++'], maxRequiredYears: null }).requiredKeywords, ['C++'], 'keywords trimmed and deduplicated');
});

test('The profile is the first round: local rules are derived from it', () => {
  const coarse = DEFAULT_SCREENING.coarse;
  assert.deepEqual(coarseFor(DEFAULT_PROFILE), coarse, 'the default profile gives exactly the old default rules (caches stay valid)');
  const any = coarseFor(profile({ careerLevels: [] }));
  assert.deepEqual([any.rejectSeniorTitles, any.requireEarlyCareerSignals, any.maxRequiredYears], [false, false, null]);
  assert.deepEqual(coarseFor(profile({ careerLevels: ['junior', 'senior'] })), any);
  const mid = coarseFor(profile({ careerLevels: ['junior', 'mid'], maxRequiredYears: 5 }));
  assert.deepEqual([mid.rejectSeniorTitles, mid.requireEarlyCareerSignals, mid.maxRequiredYears], [true, false, 5]);
  const loose = coarseFor(profile({ technicalOnly: false, excludedKeywords: ['unpaid'] }));
  assert.deepEqual([loose.rejectNonTechnical, loose.requireTechnicalSignals, loose.excludedKeywords, loose.rejectForeignLocations], [false, false, ['unpaid'], true]);
  assert.equal(loosensLevelRules(DEFAULT_PROFILE, profile({ careerLevels: [] })), true);
  assert.equal(loosensLevelRules(DEFAULT_PROFILE, profile({ maxRequiredYears: 3 })), true);
  assert.equal(loosensLevelRules(profile({ careerLevels: [] }), DEFAULT_PROFILE), false);
  assert.equal(loosensLevelRules(DEFAULT_PROFILE, profile({ excludedKeywords: ['x'] })), false);
  // The rules really change: a senior posting reaches the AI when any level is allowed.
  const senior = { ...job, title: 'Senior Backend Engineer', description: 'Requirements: minimum 6 years of professional experience. Python services.' };
  assert.ok(ruleRejection(senior, coarse)); assert.ok(localShortlist(senior, coarseFor(profile({ careerLevels: ['mid'], maxRequiredYears: 5 }))).reason);
  const relaxed = effectiveRules({ ...DEFAULT_SCREENING, profile: profile({ careerLevels: [] }) });
  assert.equal(ruleRejection(senior, relaxed.coarse, relaxed.profile), null); assert.equal(localShortlist(senior, relaxed.coarse).reason, null);
});

test('AI decisions are checked against the profile', () => {
  assert.equal(parseDecision(decision, job).accepted, true);
  const both = { ...decision, countries: ['CN', 'US'], locationEvidence: 'United States' };
  assert.deepEqual(parseDecision(both, job, DEFAULT_SCREENING.coarse, profile({ countries: ['US'] })).countries, ['US'], 'other countries are dropped');
  assert.equal(parseDecision(decision, job, DEFAULT_SCREENING.coarse, profile({ countries: ['CN'] })).accepted, false);
  const senior = { ...decision, careerLevel: 'senior' };
  assert.equal(parseDecision(senior, job).accepted, false);
  const any = profile({ careerLevels: [] });
  assert.equal(parseDecision(senior, job, coarseFor(any), any).careerLevel, 'senior', 'any level keeps the AI label');
  assert.equal(parseDecision(decision, job, DEFAULT_SCREENING.coarse, profile({ careerLevels: ['internship'] })).accepted, false);
  assert.equal(parseDecision(decision, job, DEFAULT_SCREENING.coarse, profile({ categories: ['data_science'] })).accepted, false);
  assert.equal(parseDecision(decision, job, DEFAULT_SCREENING.coarse, profile({ categories: ['data_science', 'backend_distributed'] })).accepted, true);
  assert.throws(() => parseDecision({ ...decision, countries: ['CA'] }, job, DEFAULT_SCREENING.coarse, any), 'labels outside CN/US are still invalid output');
});

test('A single target country rejects jobs located only in the other one', () => {
  const coarse = DEFAULT_SCREENING.coarse;
  const shanghai = { ...job, location: 'Shanghai, China' }, both = { ...job, location: 'Shanghai, China; New York, United States' };
  assert.equal(ruleRejection(shanghai, coarse, DEFAULT_PROFILE), null);
  assert.match(ruleRejection(shanghai, coarse, profile({ countries: ['US'] })), /目标国家/);
  assert.equal(ruleRejection(both, coarse, profile({ countries: ['US'] })), null, 'multi-country stays for the AI');
  assert.match(ruleRejection(job, coarse, profile({ countries: ['CN'] })), /目标国家/);
  assert.equal(ruleRejection(shanghai, { ...coarse, rejectForeignLocations: false }, profile({ countries: ['US'] })), null);
  assert.equal(rejectionBucket('工作地点明确不在目标国家'), 'location');
  assert.equal(rejectionBucket('职位明确要求资深或管理级别'), 'level');
  assert.equal(rejectionBucket('本地预筛：必备经验超过 2 年阈值'), 'level');
  assert.equal(rejectionBucket('本地预筛：包含已排除的关键词'), 'keyword');
  assert.equal(rejectionBucket('本地预筛：没有软件、数据、量化或相关技术职责线索'), 'role');
});

test('Settings store the profile with the shared version; omitting it keeps the stored one', async t => {
  const { db } = localD1(t);
  const before = await screeningSettings(db);
  assert.deepEqual(before.profile, DEFAULT_PROFILE);
  const usOnly = profile({ countries: ['US'], retentionDays: 10 });
  const saved = await saveScreeningSettings(db, { profile: usOnly, version: before.version });
  assert.deepEqual(saved.profile, usOnly); assert.equal(saved.version, before.version + 1); assert.equal(saved.aiPrompt, before.aiPrompt, 'saving the profile keeps the prompt');
  const kept = await saveScreeningSettings(db, { aiPrompt: 'My prompt', version: saved.version });
  assert.deepEqual(kept.profile, usOnly, 'saving the prompt leaves the profile alone');
  assert.deepEqual(await searchProfile(db), usOnly);
  const strict = await saveScreeningSettings(db, { profile: profile({ excludedKeywords: ['unpaid'], technicalOnly: false }), version: kept.version });
  assert.deepEqual([strict.coarse.excludedKeywords, strict.coarse.requireTechnicalSignals], [['unpaid'], false], 'the returned first round follows the profile');
  for (const bad of [{ profile: { ...usOnly, countries: [] }, version: 1 }, { version: 1 }, { coarse: before.coarse, aiPrompt: 'x', version: 1 }, { aiPrompt: '', version: 1 }])
    assert.throws(() => parseScreeningInput(bad), ScreeningInputError, JSON.stringify(bad).slice(0, 60));
});

test('Settings saved before the merge carry their coarse keywords, years and switches into the profile', async t => {
  const { db } = localD1(t);
  const legacy = { ...DEFAULT_SCREENING.coarse, requiredKeywords: ['Rust'], excludedKeywords: ['unpaid'], extraTechnicalKeywords: ['GIS'], maxRequiredYears: 3, rejectNonTechnical: false, requireTechnicalSignals: false };
  await db.prepare('UPDATE screening_settings SET coarse_json=?1,profile_json=NULL WHERE id=1').bind(JSON.stringify(legacy)).run();
  const migrated = (await screeningSettings(db)).profile;
  assert.deepEqual([migrated.requiredKeywords, migrated.excludedKeywords, migrated.extraTechnicalKeywords, migrated.maxRequiredYears, migrated.technicalOnly],
    [['Rust'], ['unpaid'], ['GIS'], 3, false]);
  // An older profile with mid-level used to widen the limit to 5 at sync time; that becomes the stored value.
  await db.prepare('UPDATE screening_settings SET profile_json=?1 WHERE id=1').bind(JSON.stringify({ countries: ['US'], careerLevels: ['junior', 'mid'], categories: DEFAULT_PROFILE.categories, retentionDays: 7, undatedLimit: 50 })).run();
  assert.equal((await searchProfile(db)).maxRequiredYears, 5);
  assert.equal((await searchProfile(db)).requiredKeywords[0], 'Rust');
  // Fields stored in the profile win over the legacy copy.
  await db.prepare('UPDATE screening_settings SET profile_json=?1 WHERE id=1').bind(JSON.stringify({ ...DEFAULT_PROFILE, requiredKeywords: [] })).run();
  assert.deepEqual((await searchProfile(db)).requiredKeywords, []);
});

test('A stored copy of the old default prompt is read back as the template', async t => {
  const { db } = localD1(t);
  const legacy = fs.readFileSync('tests/fixtures/legacy-ai-prompt.txt', 'utf8');
  await db.prepare('UPDATE screening_settings SET ai_prompt=?1 WHERE id=1').bind(legacy).run();
  assert.equal((await screeningSettings(db)).aiPrompt, DEFAULT_SCREENING.aiPrompt);
  await db.prepare('UPDATE screening_settings SET ai_prompt=?1 WHERE id=1').bind('My own prompt').run();
  assert.equal((await screeningSettings(db)).aiPrompt, 'My own prompt');
});

test('The job list uses the profile retention and hides jobs outside its scope', async t => {
  const { db } = localD1(t);
  db.prepare("INSERT INTO sources(id,name,url,adapter) VALUES(1,'S','https://s.test','auto')").exec();
  const now = new Date('2026-12-07T12:00:00Z');
  const add = (id, daysAgo, analysis) => db.prepare(`INSERT INTO jobs(id,source_id,source_external_key,dedupe_key,canonical_url,company,title,location,description,posted_at,
    publication_verified,first_seen_at,last_seen_at,updated_at,ai_policy,ai_analysis) VALUES(?1,1,?2,?2,?3,'Co','T','NY','jd',?4,1,?4,?4,?4,?5,?6)`)
    .bind(id, 'k' + id, 'https://s.test/' + id, new Date(now.getTime() - daysAgo * 86_400_000).toISOString(), AI_POLICY,
      JSON.stringify({ accepted: true, categories: ['backend_distributed'], careerLevel: 'new_grad', countries: ['US'], techStack: [], ...analysis })).exec();
  add(1, 1, {}); add(2, 9, {}); add(3, 1, { countries: ['CN'] }); add(4, 1, { careerLevel: 'senior' }); add(5, 1, { categories: ['data_science'] });
  const ids = async p => {
    const q = jobQuery(new URL('http://x/api/jobs?freshness=published,new,uncertain,baseline'), now, p);
    return (await db.prepare(`SELECT j.id FROM jobs j WHERE ${q.where} ORDER BY j.id`).bind(...q.bindings).all()).results.map(r => r.id);
  };
  assert.deepEqual(await ids(DEFAULT_PROFILE), [1, 3, 4, 5], 'default scope adds no conditions (old jobs stay visible)');
  assert.deepEqual(await ids(profile({ retentionDays: 10 })), [1, 2, 3, 4, 5]);
  assert.deepEqual(await ids(profile({ countries: ['US'] })), [1, 5], 'a non-default scope applies all three conditions');
  assert.deepEqual(await ids(profile({ careerLevels: ['senior'] })), [4]);
  assert.deepEqual(await ids(profile({ categories: ['data_science'] })), [5]);
  assert.equal(retentionCutoff(profile({ retentionDays: 3 }), now.getTime()), now.getTime() - 3 * 86_400_000);
});

test('Crawl filters carry the undated limit and retention from the profile', () => {
  const rows = Array.from({ length: 80 }, (_, i) => ({ id: i, date: null }));
  assert.equal(selectPostingRows(rows, row => row.date, row => row.id, undefined, false).length, 50);
  const limited = withScreeningRules({ ...DEFAULT_SCREENING, profile: profile({ undatedLimit: 7, retentionDays: 12 }) }, () =>
    [selectPostingRows(rows, row => row.date, row => row.id, undefined, false).length, currentCrawlFilters()]);
  assert.equal(limited[0], 7);
  assert.deepEqual(limited[1], { rejectForeignLocations: true, undatedLimit: 7, retentionDays: 12 });
  assert.deepEqual(withScreeningRules({ coarse: undefined, aiPrompt: '' }, () => currentCrawlFilters()), DEFAULT_CRAWL_FILTERS, 'requests without rules use the defaults');
  assert.equal(withCrawlFilters({ ...DEFAULT_CRAWL_FILTERS, undatedLimit: 0 }, () => selectPostingRows(rows, row => row.date).length), 0);
  assert.deepEqual(DEFAULT_CRAWL_FILTERS, { rejectForeignLocations: DEFAULT_SCREENING.coarse.rejectForeignLocations, undatedLimit: DEFAULT_PROFILE.undatedLimit, retentionDays: DEFAULT_PROFILE.retentionDays });
});
