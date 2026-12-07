import { test } from 'node:test';
import assert from 'node:assert/strict';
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
