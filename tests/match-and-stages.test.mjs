import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestResumeMatch, skillMatch } from '../src/modules/screening/domain/match.ts';
import { buildAnalyticsItem } from '../src/modules/applications/server/analytics.ts';
import {
  interviewRoundRows, matchOutcomes, responseCurves, stageConversions, stageDurations, linkedItems, UNSPLIT_INTERVIEW,
} from '../src/modules/applications/domain/analytics-view.ts';
import { applicationInput, nextStageDetail, ApplicationInputError } from '../src/modules/applications/domain/types.ts';

const now = new Date('2026-12-01T12:00:00Z');
const days = ago => new Date(now.getTime() - ago * 86400000).toISOString();

test('skill match normalizes aliases and handles a JD or resume without skills', () => {
  assert.deepEqual(skillMatch(['golang', 'K8s', 'Spark', 'python3'], ['Go', 'kubernetes', 'Python']),
    { score: 75, matched: ['Go', 'Kubernetes', 'Python'], missing: ['Spark'] });
  assert.equal(skillMatch([], ['Go']), null, 'JD without skills is not scored');
  assert.deepEqual(skillMatch(['Go', 'Rust'], []), { score: 0, matched: [], missing: ['Go', 'Rust'] });
  const resumes = [
    { id: 1, name: 'Infra', version: 3, skills: ['Go'] },
    { id: 2, name: 'Empty', version: 1, skills: [] },
    { id: 3, name: 'Backend', version: 2, skills: ['go', 'rust'] },
    { id: 4, name: 'Same', version: 1, skills: ['Go', 'Rust'] },
  ];
  assert.deepEqual(bestResumeMatch(['Go', 'Rust'], resumes).resume, { id: 3, name: 'Backend', version: 2 }, 'highest score; ties keep the earlier resume');
  assert.equal(bestResumeMatch([], resumes), null);
  assert.equal(bestResumeMatch(['Go'], [{ id: 2, name: 'Empty', version: 1, skills: [] }]), null, 'no resume has tags');
});

const row = fields => ({
  id: 1, company: 'C', title: 'T', status: 'applied', applied_at: days(40), created_at: days(41), location: 'United States',
  description: '', resume_snapshot: null, ai_analysis: null, first_seen_at: null, events: [], ...fields,
});
const item = (id, fields) => buildAnalyticsItem(row({ id, ...fields }), now);

test('stage conversion: rejected at a stage, skipped stages, and applications still waiting', () => {
  const items = [
    item(1, { status: 'rejected', events: [['applied', days(40)], ['screening', days(35)], ['rejected', days(30)]] }), // stopped at screening
    item(2, { status: 'interview', events: [['applied', days(40)], ['interview', days(30)]] }), // skipped screening and OA, then silent
    item(3, { status: 'applied', applied_at: days(5), events: [['applied', days(5)]] }), // still waiting
    item(4, { status: 'offer', events: [['applied', days(40)], ['screening', days(38)], ['oa', days(35)], ['interview', days(30)], ['offer', days(20)]] }),
    item(5, { status: 'applied', events: [['applied', days(40)], ['saved', days(0)]] }), // ghosted; a late "saved" record is not news
    item(6, { status: 'withdrawn', events: [['applied', days(40)], ['withdrawn', days(39)]] }),
  ];
  const rows = Object.fromEntries(stageConversions(items, now).map(row => [row.stage, row]));
  assert.deepEqual(rows.applied.fates, { advanced: 3, rejected: 0, stalled: 1, withdrawn: 1, pending: 1 });
  assert.deepEqual([rows.applied.conversion.n, rows.applied.conversion.total], [3, 4], 'pending and withdrawn are not in the denominator');
  assert.equal(rows.screening.reached, 2, 'the application that skipped screening is not counted there');
  assert.deepEqual(rows.screening.fates, { advanced: 1, rejected: 1, stalled: 0, withdrawn: 0, pending: 0 });
  assert.equal(rows.oa.reached, 1);
  assert.equal(rows.interview.reached, 2);
  assert.deepEqual([rows.interview.fates.advanced, rows.interview.fates.stalled], [1, 1]);
  assert.equal(rows.offer.reached, 1);
  assert.equal(rows.applied.conversion.small, true, 'N < 5 is flagged');
  assert.deepEqual(linkedItems(items, { kind: 'stage', stage: 'interview' }).map(i => i.id), [2, 4]);

  const durations = Object.fromEntries(stageDurations(items).map(row => [row.stage, row]));
  assert.deepEqual([durations.screening.n, durations.screening.median], [2, 4]);
  assert.deepEqual([durations.applied.min, durations.applied.max], [1, 10]);
});

test('interview rounds: later rounds count as advancing; records without rounds are "not split"', () => {
  const items = [
    item(1, { status: 'rejected', events: [['interview', days(30)], ['interview', days(25), '一面'], ['interview', days(20), '二面'], ['rejected', days(15)]] }),
    item(2, { status: 'offer', events: [['interview', days(30), '一面'], ['offer', days(10)]] }),
    item(3, { status: 'interview', events: [['interview', days(30)]] }),
    item(4, { status: 'interview', events: [['interview', days(3), 'HR 面']] }),
  ];
  const rows = Object.fromEntries(interviewRoundRows(items, now).map(row => [row.label, row]));
  assert.deepEqual(Object.keys(rows), ['一面', '二面', UNSPLIT_INTERVIEW, 'HR 面'], 'presets first, then not split, then custom');
  assert.deepEqual([rows['一面'].reached, rows['一面'].fates.advanced], [2, 2]);
  assert.equal(rows['二面'].fates.rejected, 1);
  assert.equal(rows[UNSPLIT_INTERVIEW].fates.stalled, 1);
  assert.equal(rows['HR 面'].fates.pending, 1);
});

test('response curves only count applications old enough for each day', () => {
  const items = [
    item(1, { status: 'screening', applied_at: days(20), events: [['applied', days(20)], ['screening', days(18)]] }),
    item(2, { status: 'applied', applied_at: days(20), events: [['applied', days(20)]] }),
    item(3, { status: 'applied', applied_at: days(1), events: [['applied', days(1)]] }),
    item(4, { status: 'withdrawn', applied_at: days(20), events: [['applied', days(20)], ['withdrawn', days(19)]] }),
  ];
  const curves = responseCurves(items, now, { maxDay: 28 });
  assert.equal(curves.all[0].total, 3, 'withdrawn without a reply is left out');
  assert.deepEqual([curves.all[1].n, curves.all[1].total], [0, 3]);
  assert.deepEqual([curves.all[2].n, curves.all[2].total], [1, 2], 'the 1-day-old application drops out from day 2');
  assert.equal(curves.all.length, 21, 'no points beyond the oldest application');
  assert.equal(curves.cohorts.length, 2);
});

test('match buckets use the snapshot score at apply time', () => {
  const resume = tech => JSON.stringify({ id: 1, name: 'R', target_role: '', created_at: days(90), version: 1, tech_stack: tech, pdf_name: null, selected_at: days(40) });
  const jd = JSON.stringify({ accepted: true, techStack: [{ name: 'Go' }, { name: 'Rust' }] });
  const items = [
    item(1, { status: 'interview', resume_snapshot: resume(['Go', 'Rust']), ai_analysis: jd, events: [['interview', days(30)]] }),
    item(2, { status: 'rejected', resume_snapshot: resume(['Go']), ai_analysis: jd, events: [['rejected', days(30)]] }),
    item(3, { status: 'applied', resume_snapshot: resume([]), ai_analysis: jd }),
    item(4, { status: 'applied' }),
  ];
  assert.deepEqual(items.map(i => i.matchScore), [100, 50, 0, null]);
  const groups = Object.fromEntries(matchOutcomes(items).map(group => [group.key, group]));
  assert.deepEqual([groups.high.items.length, groups.high.interviewed.n, groups.high.interviewed.total], [1, 1, 1]);
  assert.deepEqual([groups.mid.replied.n, groups.mid.interviewed.n], [1, 0]);
  assert.equal(groups.low.items.length, 1);
  assert.equal(groups.unknown.items.length, 1);
});

test('interview round input: only interviews have a round; it is kept until the status changes', () => {
  const base = { resume: '', email: '', applied_at: null, status: 'interview', status_at: '2026-12-01T00:00:00Z', version: 1 };
  assert.deepEqual(applicationInput({ ...base, stage_detail: '  二面 ' }).stageDetail, { changed: true, value: '二面' });
  assert.deepEqual(applicationInput(base).stageDetail, { changed: false, value: null });
  assert.throws(() => applicationInput({ ...base, status: 'oa', stage_detail: '一面' }), ApplicationInputError);
  assert.throws(() => applicationInput({ ...base, stage_detail: 'x'.repeat(41) }), ApplicationInputError);
  const previous = { status: 'interview', stage_detail: '一面' };
  assert.equal(nextStageDetail(previous, 'interview', { changed: false, value: null }), '一面');
  assert.equal(nextStageDetail(previous, 'interview', { changed: true, value: '终面' }), '终面');
  assert.equal(nextStageDetail(previous, 'offer', { changed: false, value: null }), null);
  assert.equal(nextStageDetail({ status: 'oa', stage_detail: null }, 'interview', { changed: false, value: null }), null);
});
