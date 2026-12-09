// Off-peak review (DeepSeek peak hours defer AI requests) and the local rule audit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localD1 } from './local-d1.mjs';
import { DEFAULT_PEAK_WINDOWS, isPeak, nextOffPeak, nextPeakStart, parsePeakWindows, readPeakWindows } from '../src/modules/screening/budget/peak.ts';
import { DailyModelLimit, PeakHoursDeferral, dailyModelBudget, reserveModelRequest } from '../src/modules/screening/budget/daily-budget.ts';
import { aiSettings, parseAiSettingsInput, saveAiSettings } from '../src/modules/screening/budget/ai-settings.ts';
import { estimateAiCost } from '../src/modules/screening/domain/cost.ts';
import { auditRuleSamples, recordRuleSample, ruleAuditSummary, SAMPLES_PER_DAY } from '../src/modules/screening/server/rule-audit.ts';

const windows = [...DEFAULT_PEAK_WINDOWS];
const at = iso => new Date(iso);
// 2026-12-09 is a Wednesday; 2026-12-12 a Saturday.
test('Peak hours: UTC windows on weekdays only, with boundaries', () => {
  assert.equal(isPeak(at('2026-12-09T00:59:59Z'), windows), false);
  assert.equal(isPeak(at('2026-12-09T01:00:00Z'), windows), true);
  assert.equal(isPeak(at('2026-12-09T03:59:59Z'), windows), true);
  assert.equal(isPeak(at('2026-12-09T04:00:00Z'), windows), false, 'the end is exclusive');
  assert.equal(isPeak(at('2026-12-09T07:30:00Z'), windows), true);
  assert.equal(isPeak(at('2026-12-12T07:30:00Z'), windows), false, 'Saturday is off-peak');
  assert.equal(isPeak(at('2026-12-13T02:00:00Z'), windows), false, 'Sunday is off-peak');
  assert.equal(isPeak(at('2026-12-09T07:30:00Z'), []), false, 'no windows: never peak');
});

test('Next off-peak and next peak, across adjacent windows, midnight and weekends', () => {
  assert.equal(nextOffPeak(at('2026-12-09T02:15:00Z'), windows).toISOString(), '2026-12-09T04:00:00.000Z');
  assert.equal(nextOffPeak(at('2026-12-09T05:00:00Z'), windows).toISOString(), '2026-12-09T05:00:00.000Z', 'already off-peak');
  assert.equal(nextOffPeak(at('2026-12-09T02:00:00Z'), ['01:00-04:00', '04:00-06:00']).toISOString(), '2026-12-09T06:00:00.000Z', 'adjacent windows chain');
  // A window to midnight followed by one from midnight on the next weekday.
  assert.equal(nextOffPeak(at('2026-12-08T23:00:00Z'), ['00:00-02:00', '22:00-24:00']).toISOString(), '2026-12-09T02:00:00.000Z');
  assert.equal(nextOffPeak(at('2026-12-11T23:00:00Z'), ['00:00-02:00', '22:00-24:00']).toISOString(), '2026-12-12T00:00:00.000Z', 'Friday night ends at the weekend');
  assert.equal(nextPeakStart(at('2026-12-09T04:30:00Z'), windows).toISOString(), '2026-12-09T06:00:00.000Z');
  assert.equal(nextPeakStart(at('2026-12-11T12:00:00Z'), windows).toISOString(), '2026-12-14T01:00:00.000Z', 'Friday evening: Monday');
  assert.equal(nextPeakStart(at('2026-12-09T04:30:00Z'), []), null);
});

test('Peak windows validate; stored values fall back to the defaults', () => {
  assert.deepEqual(parsePeakWindows(['06:00-10:00', ' 01:00-04:00 ', '01:00-04:00']), ['01:00-04:00', '06:00-10:00']);
  assert.deepEqual(parsePeakWindows(['22:00-24:00']), ['22:00-24:00']);
  for (const bad of [['1:00-4:00'], ['04:00-01:00'], ['10:00-10:00'], ['23:00-25:00'], 'x', [1], Array(7).fill('01:00-02:00')])
    assert.throws(() => parsePeakWindows(bad), Error, JSON.stringify(bad));
  assert.deepEqual(readPeakWindows('nonsense'), windows);
  assert.deepEqual(parseAiSettingsInput({ offPeakOnly: false, peakWindows: [] }), { offPeakOnly: false, peakWindows: [] });
  assert.deepEqual(parseAiSettingsInput({ dailyLimit: 20 }), { dailyLimit: 20 });
  for (const bad of [{ offPeakOnly: 'yes', peakWindows: [] }, { offPeakOnly: true }, { offPeakOnly: true, peakWindows: [], extra: 1 }, null])
    assert.throws(() => parseAiSettingsInput(bad), Error, JSON.stringify(bad));
});

test('With off-peak review on, a peak-hour request is deferred unless allowed; budget rules still apply', async t => {
  const { db } = localD1(t);
  // Both on New York day 2026-12-09 (the daily budget is per New York day).
  const peak = at('2026-12-09T07:30:00Z'), offPeak = at('2026-12-09T05:30:00Z');
  assert.equal(await reserveModelRequest(db, peak), 1, 'tests run with off-peak review off');
  const saved = await saveAiSettings(db, { offPeakOnly: true, peakWindows: windows });
  assert.deepEqual([saved.offPeakOnly, saved.peakWindows], [true, windows]);
  assert.deepEqual((await aiSettings(db)).peakWindows, windows);
  const deferred = await reserveModelRequest(db, peak).catch(error => error);
  assert(deferred instanceof PeakHoursDeferral); assert(deferred instanceof DailyModelLimit, 'the queue treats it like a used-up budget');
  assert.equal(deferred.resumesAt.toISOString(), '2026-12-09T10:00:00.000Z'); assert.match(deferred.message, /10:00 UTC/);
  assert.equal(await reserveModelRequest(db, peak, { allowPeak: true }), 2, 'the user may review at the peak rate');
  assert.equal(await reserveModelRequest(db, offPeak), 3);
  const budget = await dailyModelBudget(db, peak);
  assert.deepEqual([budget.offPeakOnly, budget.peakNow, budget.offPeakAt, budget.nextPeakAt], [true, true, '2026-12-09T10:00:00.000Z', '2026-12-10T01:00:00.000Z']);
  await saveAiSettings(db, { dailyLimit: 3 });
  await assert.rejects(reserveModelRequest(db, offPeak), error => error instanceof DailyModelLimit && !(error instanceof PeakHoursDeferral), 'limit first');
});

test('Cost is exact when requests are split by peak hours (off-peak at half price)', () => {
  const row = { model: 'deepseek-flash', prompt_tokens: 3_000_000, completion_tokens: 300_000, cached_tokens: 0 };
  assert.deepEqual(estimateAiCost([{ ...row, peak: true }]), { low: 1.26, high: 1.26 });
  assert.deepEqual(estimateAiCost([{ ...row, peak: false }]), { low: 0.63, high: 0.63 });
  assert.deepEqual(estimateAiCost([row]), { low: 0.63, high: 1.26 }, 'unknown time: a range');
});

const sampleJob = n => ({ externalId: String(n), company: 'Co', title: 'Recruiter ' + n, location: 'New York, US', canonicalUrl: 'https://x.test/' + n, description: 'Recruit people.' });

test('Rule audit: a few samples per rule and day, audited without being stored, stopping at the budget', async t => {
  const { db, sqlite } = localD1(t);
  for (let n = 0; n < 4; n++) await recordRuleSample(db, 'non_technical', sampleJob(n));
  await recordRuleSample(db, 'non_technical', sampleJob(1));
  for (let n = 10; n < 20; n++) await recordRuleSample(db, ['foreign_location', 'no_technical_signal', 'excluded_keyword', 'required_keyword'][n % 4], sampleJob(n));
  const counts = Object.fromEntries(sqlite.prepare('SELECT rule,COUNT(*) AS n FROM rule_audit_samples GROUP BY rule').all().map(r => [r.rule, r.n]));
  assert.equal(counts.non_technical, 2, 'two per rule');
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), SAMPLES_PER_DAY, 'six per day');
  let calls = 0;
  const classifier = { async audit(job) {
    calls++;
    if (calls === 4) throw new DailyModelLimit(5);
    return job.title.endsWith('0') ? { accepted: true, reason: '其实是技术招聘工具岗位' } : { accepted: false, reason: '招聘岗位' };
  } };
  assert.equal(await auditRuleSamples(db, classifier), 3);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM rule_audit_samples').get().n, 3, 'samples after the budget stop are kept');
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM jobs').get().n, 0, 'audits never store jobs');
  const summary = await ruleAuditSummary(db);
  assert.equal(summary.pending, 3);
  assert.equal(summary.rules.reduce((n, row) => n + row.audited, 0), 3);
  assert.equal(summary.rules.find(row => row.rule === 'non_technical').relevant, 1);
  assert.deepEqual(summary.examples.map(example => example.title), ['Co · Recruiter 10', 'Co · Recruiter 0'], 'newest first');
  // Audited samples still count toward today's quota.
  await recordRuleSample(db, 'non_technical', sampleJob(99));
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM rule_audit_samples WHERE rule='non_technical'").get().n, 0);
});

test('An audit labels a rule-rejected job without the local rules and keeps its cache apart', async t => {
  const { createJobClassifier } = await import('../src/modules/screening/server/classifier.ts');
  const { db, sqlite } = localD1(t);
  const job = { externalId: 'a', company: 'Co', title: 'Technical Recruiter', location: 'New York, United States', canonicalUrl: 'https://x.test/a',
    description: 'Recruit engineers and build Python tooling for the hiring pipeline. Location: United States.' };
  const answer = { accepted: true, categories: ['related_technical'], careerLevel: 'junior', countries: ['US'], techStack: [{ name: 'Python', evidence: 'build Python tooling' }],
    roleEvidence: 'build Python tooling', levelEvidence: 'Technical Recruiter', locationEvidence: 'United States', reason: '包含技术工具开发' };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }); });
  const classifier = createJobClassifier(db, { apiKey: 'test-only', model: 'deepseek-flash' });
  const regular = await classifier.evaluate(job);
  assert.equal(regular.accepted, false, 'the regular path rejects it locally'); assert.equal(calls, 0);
  const audited = await classifier.audit(job);
  assert.equal(audited.accepted, true); assert.equal(calls, 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM job_evaluations WHERE cache_key LIKE 'audit:%'").get().n, 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM job_evaluations WHERE cache_key NOT LIKE 'audit:%'").get().n, 0, 'the regular cache is untouched');
});
