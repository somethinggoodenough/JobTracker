import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localD1 } from './local-d1.mjs';
import { listSources, setSourcesPaused } from '../src/modules/sources/server/source-service.ts';
import { AppError } from '../src/shared/lib/errors.ts';

function seed(db) {
  for (const [id, enabled] of [[1, 1], [2, 1], [3, 0]])
    db.prepare("INSERT INTO sources(id,name,url,adapter,enabled) VALUES(?1,?2,?3,'auto',?4)").bind(id, 'S' + id, 'https://s.test/' + id, enabled).exec();
}

test('Pausing is independent of verification state and can be undone in bulk', async t => {
  const { db, sqlite } = localD1(t);
  seed(db);
  assert.deepEqual(await setSourcesPaused(db, [1, 3, 3], true), { changed: 2, paused: true });
  const rows = Object.fromEntries((await listSources(db)).map(row => [row.id, row]));
  assert.equal(rows[1].paused, 1); assert.ok(rows[1].paused_at);
  assert.equal(rows[1].enabled, 1, 'pausing keeps the verification state');
  assert.equal(rows[3].paused, 1); assert.equal(rows[2].paused, 0);
  // The sync crawls exactly enabled and unpaused sources.
  assert.deepEqual(sqlite.prepare('SELECT id FROM sources WHERE enabled = 1 AND paused = 0 ORDER BY id').all().map(row => row.id), [2]);
  await setSourcesPaused(db, [1, 3], false);
  const resumed = await listSources(db);
  assert.ok(resumed.every(row => row.paused === 0 && row.paused_at === null));
});

test('Pausing rejects empty or unknown source lists', async t => {
  const { db } = localD1(t);
  seed(db);
  await assert.rejects(setSourcesPaused(db, [], true), error => error instanceof AppError && error.status === 400);
  await assert.rejects(setSourcesPaused(db, [999], true), error => error instanceof AppError && error.status === 404);
});
