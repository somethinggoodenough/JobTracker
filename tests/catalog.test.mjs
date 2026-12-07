// The catalog JSON is edited by hand and by tools/sources/*; validate it like code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import profiles from '../src/modules/catalog/data/company-profiles.json' with { type: 'json' };
import registry from '../src/modules/catalog/data/source-registry.json' with { type: 'json' };
import countries from '../src/modules/catalog/data/company-countries.json' with { type: 'json' };
import { isAdapterId } from '../src/modules/crawling/adapters/registry.ts';

const url = z.string().refine(value => URL.canParse(value), 'invalid URL');
const registryEntry = z.object({ name: z.string().min(1), url, kind: z.enum(['portfolio', 'provider', 'company']), note: z.string().optional() }).strict();
const profile = z.object({
  name: z.string().min(1), adapter: z.string(), url, account: z.string().optional(), allowEmpty: z.boolean().optional(),
  unavailableReason: z.string().optional(), site: z.string().optional(),
}).strict();

test('Source registry entries are well-formed and unique', () => {
  for (const entry of registry) registryEntry.parse(entry);
  assert.equal(new Set(registry.map(entry => entry.name)).size, registry.length, 'duplicate registry name');
  assert.equal(new Set(registry.map(entry => entry.url)).size, registry.length, 'duplicate registry URL');
});

test('Company profiles use registered adapters and belong to a registry source', () => {
  const names = new Set(registry.map(entry => entry.name));
  for (const entry of profiles) {
    profile.parse(entry);
    assert.ok(isAdapterId(entry.adapter), `${entry.name}: unknown adapter ${entry.adapter}`);
    assert.ok(names.has(entry.name), `${entry.name}: not in source-registry.json`);
  }
  assert.equal(new Set(profiles.map(entry => entry.name)).size, profiles.length, 'duplicate profile name');
});

test('Company countries list names once per country', () => {
  for (const [country, list] of Object.entries(countries)) {
    assert.ok(['CN', 'US'].includes(country));
    assert.equal(new Set(list).size, list.length, `duplicate name in ${country}`);
  }
});
