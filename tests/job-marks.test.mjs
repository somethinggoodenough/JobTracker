import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localD1 } from './local-d1.mjs';
import { markJob } from '../src/modules/jobs/server/job-marks.ts';
import { jobQuery } from '../src/modules/jobs/server/job-query.ts';
import { filtersFromParams, filtersToApi, filtersToParams, activeFilterCount, emptyFilters } from '../src/modules/jobs/ui/filters.ts';
import { ALL_VIEW, DEFAULT_VIEW } from '../src/modules/jobs/domain/view.ts';
import { AI_POLICY } from '../src/modules/screening/domain/classification.ts';
import { AppError } from '../src/shared/lib/errors.ts';

function seed(db) {
  const now = new Date().toISOString();
  db.prepare("INSERT INTO sources(id,name,url,adapter) VALUES(1,'S','https://s.test','auto')").exec();
  for (const id of [1, 2, 3]) db.prepare(`INSERT INTO jobs(id,source_id,source_external_key,dedupe_key,canonical_url,company,title,location,description,posted_at,
    publication_verified,first_seen_at,last_seen_at,updated_at,ai_policy,ai_analysis) VALUES(?1,1,?2,?2,?3,'Co','T','NY','jd',?4,1,?4,?4,?4,?5,?6)`)
    .bind(id, 'key' + id, 'https://s.test/' + id, now, AI_POLICY, JSON.stringify({ accepted: true, categories: ['backend_distributed'], careerLevel: 'new_grad', countries: ['US'], techStack: [] })).exec();
}
const ids = async (db, query) => {
  const q = jobQuery(new URL('http://x/api/jobs?' + query));
  return (await db.prepare(`SELECT j.id FROM jobs j WHERE ${q.where} ORDER BY j.id`).bind(...q.bindings).all()).results.map(r => r.id);
};

test('Seen and hidden marks filter the list and can be undone', async t => {
  const { db } = localD1(t);
  seed(db);
  const seen = await markJob(db, 1, { seen: true });
  assert.ok(seen.seen_at); assert.equal(seen.hidden_at, null);
  const again = await markJob(db, 1, { seen: true }, new Date(Date.now() + 60_000));
  assert.equal(again.seen_at, seen.seen_at, 'first seen time is kept');
  await markJob(db, 2, { hidden: true, reason: 'level' });
  assert.deepEqual(await ids(db, ''), [1, 3], 'hidden excluded by default');
  assert.deepEqual(await ids(db, 'hidden=only'), [2]);
  assert.deepEqual(await ids(db, 'hidden=include'), [1, 2, 3]);
  assert.deepEqual(await ids(db, 'seen=unseen'), [3], 'unseen excludes seen and (by default) hidden');
  const unhidden = await markJob(db, 2, { hidden: false });
  assert.equal(unhidden.hidden_at, null); assert.equal(unhidden.hidden_reason, null);
  assert.deepEqual(await ids(db, ''), [1, 2, 3]);
  await assert.rejects(markJob(db, 99, { seen: true }), error => error instanceof AppError && error.status === 404);
});

test('Marks follow the dedupe key, so a re-crawled job keeps its state', async t => {
  const { db } = localD1(t);
  seed(db);
  await markJob(db, 3, { hidden: true });
  db.prepare('DELETE FROM jobs WHERE id=3').exec();
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO jobs(id,source_id,source_external_key,dedupe_key,canonical_url,company,title,location,description,posted_at,
    publication_verified,first_seen_at,last_seen_at,updated_at,ai_policy,ai_analysis) VALUES(4,1,'x4','key3','https://s.test/4','Co','T','NY','jd',?1,1,?1,?1,?1,?2,?3)`)
    .bind(now, AI_POLICY, JSON.stringify({ accepted: true, categories: ['backend_distributed'], careerLevel: 'new_grad', countries: ['US'], techStack: [] })).exec();
  assert.deepEqual(await ids(db, ''), [1, 2]);
});

test('Filters round-trip through the URL and map to API parameters', () => {
  const filters = filtersFromParams({ q: 'rust', tags: 'k8s,Python', hidden: 'only', unseen: '1', baseline: '1', page: '3', level: 'junior' });
  assert.deepEqual(filters.tags, ['kubernetes', 'python']);
  assert.deepEqual(filtersFromParams(Object.fromEntries(filtersToParams(filters))), filters);
  const api = Object.fromEntries(filtersToApi(filters));
  assert.equal(api.seen, 'unseen'); assert.equal(api.hidden, 'only'); assert.equal(api.freshness, 'published,new,uncertain,baseline'); assert.equal(api.tags, 'kubernetes,python');
  assert.equal(activeFilterCount(filters), 7);
  assert.equal(filtersToParams(emptyFilters()).toString(), '');
  assert.equal(filtersFromParams({ hidden: 'nonsense', page: '-2' }).hidden, 'exclude');
  // The legacy single "level" maps to the levels list; the API always gets the view explicitly.
  assert.deepEqual(filters.view.levels, ['junior']); assert.equal(api.levels, 'junior');
});

test('Without view parameters the default view applies; "view=all" and explicit lists override it', () => {
  const saved = { ...ALL_VIEW, countries: ['US'], levels: ['new_grad', 'junior'], maxYears: 2, hideRestricted: true };
  assert.deepEqual(filtersFromParams({}, saved).view, saved);
  assert.equal(filtersToParams(emptyFilters(saved), saved).toString(), '', 'the default view is not repeated in the URL');
  assert.equal(activeFilterCount(emptyFilters(saved), saved), 0);
  const all = filtersFromParams({ view: 'all' }, saved);
  assert.deepEqual(all.view, ALL_VIEW);
  assert.equal(filtersToParams(all, saved).toString(), 'view=all');
  assert.equal(activeFilterCount(all, saved), 4, 'four fields differ from the default view');
  const wider = filtersFromParams({ levels: 'junior,mid,senior', categories: 'data_science', maxYears: '5', restricted: 'hide' }, saved);
  assert.deepEqual(wider.view, { countries: [], levels: ['junior', 'mid', 'senior'], categories: ['data_science'], maxYears: 5, hideRestricted: true });
  assert.deepEqual(filtersFromParams(Object.fromEntries(filtersToParams(wider, saved)), saved).view, wider.view, 'round trip');
  const api = Object.fromEntries(filtersToApi(wider));
  assert.deepEqual([api.levels, api.categories, api.maxYears, api.restricted], ['junior,mid,senior', 'data_science', '5', 'hide']);
  // Every option selected means "all".
  assert.deepEqual(filtersFromParams({ countries: 'CN,US' }, saved).view.countries, []);
  assert.deepEqual(filtersFromParams({}).view, DEFAULT_VIEW);
});
