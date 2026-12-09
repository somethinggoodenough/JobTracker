// Tagging-only screening: fixed crawl scope, AI labels every level, the homepage view filters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { localD1 } from './local-d1.mjs';
import { DEFAULT_SCREENING, DEFAULT_COARSE_FILTER } from '../src/modules/screening/domain/defaults.ts';
import { DEFAULT_PROFILE, parseProfile, readProfile, coarseFor, retentionCutoff, ProfileInputError } from '../src/modules/screening/domain/profile.ts';
import { FIXED_RULES, isLegacyPrompt, systemPrompt } from '../src/modules/screening/domain/prompt.ts';
import { screeningIdentity, withScreeningRules, effectiveRules } from '../src/modules/screening/rules/context.ts';
import { ruleRejection, ruleOf, rejectionBucket } from '../src/modules/screening/server/classifier.ts';
import { screeningSettings, saveScreeningSettings, searchProfile, parseScreeningInput, ScreeningInputError } from '../src/modules/screening/server/settings.ts';
import { localShortlist } from '../src/modules/screening/rules/shortlist.ts';
import { jobQuery } from '../src/modules/jobs/server/job-query.ts';
import { defaultJobView, saveDefaultJobView } from '../src/modules/jobs/server/job-view.ts';
import { ALL_VIEW, DEFAULT_VIEW, parseView, ViewInputError, viewConditions } from '../src/modules/jobs/domain/view.ts';
import { selectPostingRows } from '../src/modules/crawling/engine/policy.ts';
import { withCrawlFilters, currentCrawlFilters, DEFAULT_CRAWL_FILTERS } from '../src/modules/crawling/engine/filters.ts';
import { AI_POLICY } from '../src/modules/screening/domain/classification.ts';

const profile = changes => ({ ...DEFAULT_PROFILE, ...changes });
const job = { externalId: '1', company: 'Co', title: 'Backend Engineer New Grad', location: 'New York, United States', canonicalUrl: 'https://x.test/1',
  description: 'New Grad role. Build backend systems with Python. Requirements: 0-2 years experience.' };

test('The system prompt is fixed rules around the editable role guidance; the default identity is empty', () => {
  const prompt = systemPrompt(DEFAULT_SCREENING.aiPrompt);
  assert(prompt.startsWith(FIXED_RULES.before)); assert(prompt.endsWith(FIXED_RULES.after));
  assert(prompt.includes('ROLE GUIDANCE:\n' + DEFAULT_SCREENING.aiPrompt));
  for (const text of ['ANY career level', 'Never reject a job because of its seniority', 'minYears', 'workAuthorization', 'usSponsorship']) assert(prompt.includes(text), text);
  assert.doesNotMatch(prompt, /\{\{/, 'no template placeholders remain');
  assert.equal(screeningIdentity(DEFAULT_SCREENING), '');
  assert.deepEqual(DEFAULT_SCREENING.coarse, coarseFor(DEFAULT_PROFILE), 'the default local rules are derived from the default crawl settings');
});

test('Only the role guidance and the local rules change the cache identity; retention does not', () => {
  const rules = changes => ({ ...DEFAULT_SCREENING, ...changes });
  assert.notEqual(screeningIdentity(rules({ aiPrompt: 'Only backend roles.' })), '');
  assert.notEqual(screeningIdentity(effectiveRules(rules({ profile: profile({ excludedKeywords: ['unpaid'] }) }))), '');
  assert.equal(screeningIdentity(effectiveRules(rules({ profile: profile({ retentionDays: 14, undatedLimit: 120 }) }))), '');
});

test('Crawl settings validate; stored scope fields from the old profile are ignored, old coarse keywords carried over', () => {
  assert.deepEqual(parseProfile({ ...DEFAULT_PROFILE, requiredKeywords: [' C++ ', 'C++'] }).requiredKeywords, ['C++']);
  for (const bad of [{ countries: ['US'] }, { technicalOnly: 'yes' }, { requiredKeywords: ['x'.repeat(81)] }, { excludedKeywords: [''] },
    { extraTechnicalKeywords: Array(51).fill('a') }, { retentionDays: 0 }, { retentionDays: 31 }, { undatedLimit: 201 }, { extra: true }])
    assert.throws(() => parseProfile({ ...DEFAULT_PROFILE, ...bad }), ProfileInputError, JSON.stringify(bad));
  assert.deepEqual(readProfile(null), DEFAULT_PROFILE);
  const old = JSON.stringify({ countries: ['US'], careerLevels: ['junior'], categories: ['data_science'], maxRequiredYears: 2, technicalOnly: true, retentionDays: 10 });
  assert.deepEqual(readProfile(old), profile({ retentionDays: 10 }), 'old scope fields are dropped');
  const coarse = JSON.stringify({ ...DEFAULT_COARSE_FILTER, requiredKeywords: ['Rust'], rejectNonTechnical: false, requireTechnicalSignals: false });
  assert.deepEqual(readProfile(null, coarse), profile({ requiredKeywords: ['Rust'], technicalOnly: false }));
  assert.deepEqual(readProfile('{"retentionDays":0}'), DEFAULT_PROFILE, 'invalid stored JSON falls back');
});

test('Local rules: no level rules; certain rules remain and are named precisely', () => {
  const coarse = coarseFor(DEFAULT_PROFILE);
  assert.deepEqual([coarse.rejectSeniorTitles, coarse.requireEarlyCareerSignals, coarse.maxRequiredYears, coarse.rejectForeignLocations], [false, false, null, true]);
  const senior = { ...job, title: 'Senior Backend Engineer', description: 'Requirements: minimum 6 years of professional experience. Python services.' };
  assert.equal(ruleRejection(senior, coarse), null); assert.equal(localShortlist(senior, coarse).reason, null);
  assert.match(ruleRejection({ ...job, location: 'Toronto, Canada' }, coarse), /工作地点/);
  assert.equal(ruleRejection({ ...job, location: 'Shanghai, China' }, coarse), null, 'both countries are crawled');
  const loose = coarseFor(profile({ technicalOnly: false, excludedKeywords: ['unpaid'] }));
  assert.equal(localShortlist({ ...job, title: 'Recruiter', description: 'Recruit people.' }, loose).reason, null);
  assert.match(ruleRejection({ ...job, description: job.description + ' unpaid' }, loose), /排除的关键词/);
  for (const [reason, rule, bucket] of [['本地预筛：包含已排除的关键词', 'excluded_keyword', 'keyword'], ['本地预筛：未包含任一必需关键词', 'required_keyword', 'keyword'],
    ['工作地点明确不在中国或美国', 'foreign_location', 'location'], ['本地预筛：明确为目标工程岗位以外的职责', 'non_technical', 'role'],
    ['本地预筛：职位标题明确属于非目标岗位', 'non_technical', 'role'], ['本地预筛：没有软件、数据、量化或相关技术职责线索', 'no_technical_signal', 'role'],
    ['JD 缺失，无法确认岗位、级别和技术要求', 'missing_jd', 'missing_jd'], ['本地预筛：必备经验超过 2 年阈值', 'required_years', 'level']]) {
    assert.equal(ruleOf(reason), rule, reason); assert.equal(rejectionBucket(reason), bucket, reason);
  }
});

test('Settings save the role guidance and the crawl settings separately under one version', async t => {
  const { db } = localD1(t);
  const before = await screeningSettings(db);
  assert.deepEqual(before.profile, DEFAULT_PROFILE); assert.equal(before.aiPrompt, DEFAULT_SCREENING.aiPrompt);
  const saved = await saveScreeningSettings(db, { profile: profile({ retentionDays: 10, excludedKeywords: ['unpaid'] }), version: before.version });
  assert.equal(saved.aiPrompt, before.aiPrompt); assert.deepEqual(saved.coarse.excludedKeywords, ['unpaid']);
  const kept = await saveScreeningSettings(db, { aiPrompt: 'Only backend roles.', version: saved.version });
  assert.equal(kept.profile.retentionDays, 10); assert.equal(kept.aiPrompt, 'Only backend roles.');
  assert.equal((await searchProfile(db)).retentionDays, 10);
  for (const bad of [{ version: 1 }, { coarse: before.coarse, version: 1 }, { aiPrompt: '', version: 1 }, { profile: { ...DEFAULT_PROFILE, countries: ['US'] }, version: 1 }])
    assert.throws(() => parseScreeningInput(bad), ScreeningInputError, JSON.stringify(bad).slice(0, 60));
});

test('A complete prompt saved before tagging-only screening is read back as the default role guidance', async t => {
  const { db } = localD1(t);
  for (const legacy of [fs.readFileSync('tests/fixtures/legacy-ai-prompt.txt', 'utf8'), 'Old template {{careerLevels}} {{countries}}']) {
    assert(isLegacyPrompt(legacy));
    await db.prepare('UPDATE screening_settings SET ai_prompt=?1 WHERE id=1').bind(legacy).run();
    assert.equal((await screeningSettings(db)).aiPrompt, DEFAULT_SCREENING.aiPrompt);
  }
  await db.prepare('UPDATE screening_settings SET ai_prompt=?1 WHERE id=1').bind('My own guidance').run();
  assert.equal((await screeningSettings(db)).aiPrompt, 'My own guidance');
});

test('The job list filters on the view in the URL; without one every stored job is in scope', async t => {
  const { db } = localD1(t);
  db.prepare("INSERT INTO sources(id,name,url,adapter) VALUES(1,'S','https://s.test','auto')").exec();
  const now = new Date('2026-12-07T12:00:00Z');
  const add = (id, daysAgo, analysis) => db.prepare(`INSERT INTO jobs(id,source_id,source_external_key,dedupe_key,canonical_url,company,title,location,description,posted_at,
    publication_verified,first_seen_at,last_seen_at,updated_at,ai_policy,ai_analysis) VALUES(?1,1,?2,?2,?3,'Co','T','NY','jd',?4,1,?4,?4,?4,?5,?6)`)
    .bind(id, 'k' + id, 'https://s.test/' + id, new Date(now.getTime() - daysAgo * 86_400_000).toISOString(), AI_POLICY,
      JSON.stringify({ accepted: true, categories: ['backend_distributed'], careerLevel: 'new_grad', countries: ['US'], techStack: [], ...analysis })).exec();
  add(1, 1, {}); add(2, 9, {}); add(3, 1, { countries: ['CN'] }); add(4, 1, { careerLevel: 'senior', minYears: 6 }); add(5, 1, { categories: ['data_science'], minYears: 2 });
  add(6, 1, { careerLevel: 'mid', minYears: 3, workAuthorization: 'citizen' });
  const ids = async (query, p = DEFAULT_PROFILE) => {
    const q = jobQuery(new URL('http://x/api/jobs?freshness=published,new,uncertain,baseline' + query), now, p);
    return (await db.prepare(`SELECT j.id FROM jobs j WHERE ${q.where} ORDER BY j.id`).bind(...q.bindings).all()).results.map(r => r.id);
  };
  assert.deepEqual(await ids(''), [1, 3, 4, 5, 6], 'no view parameters: all (retention still applies)');
  assert.deepEqual(await ids('', profile({ retentionDays: 10 })), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(await ids('&countries=US'), [1, 4, 5, 6]);
  assert.deepEqual(await ids('&levels=internship,new_grad,junior'), [1, 3, 5]);
  assert.deepEqual(await ids('&levels=senior,mid'), [4, 6]);
  assert.deepEqual(await ids('&level=senior'), [4], 'the old single parameter still works');
  assert.deepEqual(await ids('&categories=data_science'), [5]);
  assert.deepEqual(await ids('&maxYears=3'), [1, 3, 5, 6], 'jobs without a stated minimum stay');
  assert.deepEqual(await ids('&restricted=hide'), [1, 3, 4, 5]);
  assert.deepEqual(await ids('&view=all'), [1, 3, 4, 5, 6]);
  assert.deepEqual(await ids('&levels=bogus'), [1, 3, 4, 5, 6], 'unknown values are ignored');
  assert.equal(retentionCutoff(profile({ retentionDays: 3 }), now.getTime()), now.getTime() - 3 * 86_400_000);
  assert.deepEqual(viewConditions(ALL_VIEW), []);
});

test('The default view is saved and validated; migration 0021 seeds it from the old search profile', async t => {
  const { db } = localD1(t);
  assert.deepEqual(await defaultJobView(db), DEFAULT_VIEW, 'a fresh database starts with the early-career levels');
  const saved = await saveDefaultJobView(db, { countries: ['US'], levels: ['junior', 'new_grad'], categories: [], maxYears: 2, hideRestricted: true });
  assert.deepEqual(saved, { countries: ['US'], levels: ['new_grad', 'junior'], categories: [], maxYears: 2, hideRestricted: true });
  assert.deepEqual(await defaultJobView(db), saved);
  for (const bad of [{ ...ALL_VIEW, levels: ['staff'] }, { ...ALL_VIEW, maxYears: 40 }, { ...ALL_VIEW, extra: 1 }, { ...ALL_VIEW, hideRestricted: 'yes' }])
    assert.throws(() => parseView(bad), ViewInputError, JSON.stringify(bad));
  assert.deepEqual(parseView({ ...ALL_VIEW, countries: ['US', 'CN'], levels: ['internship', 'new_grad', 'junior', 'mid', 'senior'] }), ALL_VIEW, 'every option means all');

  // Seeding: apply the migrations before 0021, store an old-style profile, then apply 0021.
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const files = fs.readdirSync('db/migrations').filter(name => name.endsWith('.sql')).sort();
  for (const name of files.filter(name => name < '0021')) sqlite.exec(fs.readFileSync('db/migrations/' + name, 'utf8'));
  sqlite.prepare('UPDATE screening_settings SET profile_json=? WHERE id=1').run(JSON.stringify({ countries: ['US'], careerLevels: ['junior', 'mid'], categories: ['data_science', 'quant_development'], retentionDays: 7, undatedLimit: 50 }));
  sqlite.exec(fs.readFileSync('db/migrations/' + files.find(name => name.startsWith('0021')), 'utf8'));
  assert.deepEqual(parseView(JSON.parse(sqlite.prepare('SELECT view_json FROM job_view_settings WHERE id=1').get().view_json)),
    { countries: ['US'], levels: ['junior', 'mid'], categories: ['quant_development', 'data_science'], maxYears: null, hideRestricted: false });
});

test('Crawl filters carry the undated limit and retention from the crawl settings', () => {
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
