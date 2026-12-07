// Guards the refactor: adapter IDs are persisted in sources.adapter, and URL auto-detection
// decides which adapter a pasted URL gets. Neither may change silently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeSource } from '../src/modules/crawling/crawl-source.ts';
import { adapterIds } from '../src/modules/crawling/adapters/registry.ts';

const baseline = JSON.parse(fs.readFileSync('tests/fixtures/adapter-baseline.json', 'utf8'));
const resolve = (url, requested) => {
  try { const r = normalizeSource(url, requested); return { adapter: r.adapter, fetchUrl: r.fetchUrl }; }
  catch (error) { return { error: error.message }; }
};

test('adapter IDs match the persisted baseline', () => {
  assert.deepEqual(['auto', ...adapterIds.filter(id => id !== 'auto')].sort(), baseline.ids);
  assert.equal(new Set(adapterIds).size, adapterIds.length, 'duplicate adapter id');
});

test('URL auto-detection resolves every registry URL to the same adapter and fetch URL', () => {
  for (const [url, expected] of Object.entries(baseline.auto)) assert.deepEqual(resolve(url, 'auto'), expected, url);
});

test('explicit adapters normalize every company profile URL the same way', () => {
  for (const [key, expected] of Object.entries(baseline.explicit)) {
    const [adapter, url] = key.split(' ');
    assert.deepEqual(resolve(url, adapter), expected, key);
  }
});
