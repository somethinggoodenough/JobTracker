import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { messages } from '../src/app/messages.ts';
import { mergeMessages, translate } from '../src/shared/i18n/translate.ts';

test('Module dictionaries merge without duplicate keys', () => {
  assert.ok(Object.keys(messages).length >= 618);
  assert.throws(() => mergeMessages({ a: 'A' }, { a: 'B' }), /Duplicate UI message key: a/);
});

test('Translation keeps zh-CN keys and fills placeholders', () => {
  assert.equal(translate(messages, 'zh-CN', '{0} 小时前', 3), '3 小时前');
  assert.equal(translate(messages, 'en-US', '今日新增 · 纽约时间'), "New today · New York time");
  assert.equal(translate(messages, 'en-US', 'unknown {0}', 'x'), 'unknown x');
});

test('Every literal t("…") with Chinese text has an English translation', () => {
  const walk = (dir, out = []) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file, out); else if (/\.tsx?$/.test(entry.name)) out.push(file);
    }
    return out;
  };
  const missing = [];
  for (const file of walk('src')) {
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) {
      const key = JSON.parse(`"${match[1]}"`);
      if (/[一-鿿]/.test(key) && !Object.hasOwn(messages, key)) missing.push(`${key}  (${file})`);
    }
  }
  assert.deepEqual(missing, [], 'add these to the module ui/messages.ts');
});
