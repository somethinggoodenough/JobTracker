import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localD1 } from './local-d1.mjs';
import { followUpFor, FOLLOW_UP_DAYS } from '../src/modules/applications/domain/follow-up.ts';
import { listFollowUps, snoozeFollowUp, updateApplication } from '../src/modules/applications/server/application-service.ts';
import { applicationInput } from '../src/modules/applications/domain/types.ts';

const now = new Date('2026-12-07T12:00:00Z');
const ago = days => new Date(now.getTime() - days * 86_400_000).toISOString();
const app = (status, statusDays, extra = {}) => ({ status, created_at: ago(statusDays), status_at: ago(statusDays), applied_at: null, ...extra });

test('Follow-up rules by status and age', () => {
  assert.equal(followUpFor(app('saved', 2), now), null);
  assert.deepEqual(followUpFor(app('saved', 3), now), { reason: 'not_applied', days: 3 });
  assert.equal(followUpFor(app('applied', 6), now), null);
  assert.deepEqual(followUpFor(app('applied', 8, { applied_at: ago(8) }), now), { reason: 'no_response', days: 8 });
  assert.deepEqual(followUpFor(app('applied', 19, { applied_at: ago(19) }), now), { reason: 'near_ghost', days: 19 });
  assert.equal(followUpFor(app('applied', FOLLOW_UP_DAYS.giveUp, { applied_at: ago(FOLLOW_UP_DAYS.giveUp) }), now), null, 'long-dead applications stop nagging');
  assert.deepEqual(followUpFor(app('screening', 7, { applied_at: ago(20) }), now), { reason: 'no_response', days: 7 }, 'screening never counts as ghosted');
  assert.deepEqual(followUpFor(app('interview', 5), now), { reason: 'after_interview', days: 5 });
  for (const status of ['offer', 'accepted', 'rejected', 'withdrawn']) assert.equal(followUpFor(app(status, 60), now), null);
  assert.equal(followUpFor(app('interview', 9, { follow_up_snoozed_until: ago(-1) }), now), null, 'snoozed');
  assert.ok(followUpFor(app('interview', 9, { follow_up_snoozed_until: ago(1) }), now), 'snooze expired');
});

test('Follow-up list, snooze, and status changes clear the snooze', async t => {
  const { db } = localD1(t);
  const insert = (id, status, days) => db.prepare(`INSERT INTO applications(id,original_job_id,job_key,canonical_url,company,title,location,description,source_name,
    status,status_at,applied_at,mutation_token,created_at,updated_at) VALUES(?1,?1,?2,?2,'Co','T'||?1,'NY','jd','S',?3,?4,?4,'m',?4,?4)`)
    .bind(id, 'k' + id, status, ago(days)).exec();
  insert(1, 'applied', 19); insert(2, 'interview', 6); insert(3, 'applied', 2); insert(4, 'rejected', 40);
  const list = async () => (await listFollowUps(db, now)).followUps.map(item => [item.id, item.reason]);
  assert.deepEqual(await list(), [[1, 'near_ghost'], [2, 'after_interview']]);
  await snoozeFollowUp(db, 2, 3, now);
  assert.deepEqual(await list(), [[1, 'near_ghost']]);
  await assert.rejects(snoozeFollowUp(db, 2, 0, now), /1–30/);
  // Changing the status clears the snooze; the new status_at restarts the clock.
  const input = applicationInput({ resume: '', email: '', applied_at: ago(6), status: 'offer', status_at: now.toISOString(), version: 1 });
  await updateApplication(db, 2, input);
  const row = await db.prepare('SELECT follow_up_snoozed_until FROM applications WHERE id=2').first();
  assert.equal(row.follow_up_snoozed_until, null);
});
