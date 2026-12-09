import { baseUrl } from '../support/base-url.mjs';
// 筛选与 AI: the AI prompt (round two) saves on its own; round one is the search profile and is only
// summarized here with a link. Settings are restored at the end; no paid AI request is made.
import assert from 'node:assert/strict';
import { startBrowser } from '../support/cdp-browser.mjs';
const base = baseUrl;
async function json(path, init) { const response = await fetch(base + path, { ...init, signal: AbortSignal.timeout(60000) }); return { response, data: await response.json() }; }
const patch = payload => json('/api/ai/screening', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
const original = (await json('/api/ai/screening')).data.settings;
assert(original?.version, 'Settings API must be initialized');
const usage = (await json('/api/ai/status')).data;
const progress = (await json('/api/sync/progress')).data;
assert(!['running', 'cancelling'].includes(progress.run?.status), 'Wait for sync before testing settings');
let browser;
try {
  for (const aiPrompt of ['', 'x'.repeat(16001), null]) assert.equal((await patch({ aiPrompt, version: original.version })).response.status, 400);
  assert.equal((await patch({ coarse: original.coarse, aiPrompt: original.aiPrompt, version: original.version })).response.status, 400, 'coarse rules are no longer saved on their own');
  const custom = { aiPrompt: original.aiPrompt + '\nPrefer backend roles with Python; consider adjacent technical roles.', version: original.version };
  const saved = await patch(custom); assert.equal(saved.response.status, 200, JSON.stringify(saved.data));
  assert.deepEqual(saved.data.settings.profile, original.profile, 'saving the prompt keeps the profile');
  assert.equal((await patch(custom)).response.status, 409, 'Stale settings cannot overwrite a newer save');
  assert.equal((await json('/api/ai/screening')).data.settings.aiPrompt, custom.aiPrompt);

  browser = await startBrowser('screening-settings');
  const { targetId } = await browser.call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.call('Target.attachToTarget', { targetId, flatten: true });
  const call = (method, params = {}) => browser.call(method, params, sessionId);
  const errors = []; browser.listeners.add(m => { if (m.sessionId === sessionId && m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text); });
  await call('Page.enable'); await call('Runtime.enable');
  async function evaluate(expression) { const data = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (data.exceptionDetails) throw new Error(data.exceptionDetails.text); return data.result.value; }
  async function until(expression, label) { for (let i = 0; i < 100; i++) { try { if (await evaluate(expression)) return; } catch { /* navigating */ } await new Promise(r => setTimeout(r, 100)); } throw new Error('Timed out: ' + label); }
  const toggle = `document.querySelector('button[aria-controls="screening-settings-editor"]')`;
  async function open() {
    await until(`document.readyState==='complete' && !!document.querySelector('#daily-ai-limit') && !!${toggle}`, 'hydrated settings button');
    await until(`(() => { if (!document.querySelector('#screening-ai-prompt')) ${toggle}.click(); return !!document.querySelector('#screening-ai-prompt'); })()`, 'prompt editor');
  }
  async function fill(selector, value) { await evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`); }
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await call('Page.navigate', { url: base + '/settings/screening' });
  // Round one: a summary of the profile's local rules with a link to edit them.
  await until(`!!document.querySelector('section[aria-label="第一轮：本地初筛"] li')`, 'first-round summary');
  assert(await evaluate(`document.querySelector('section[aria-label="第一轮：本地初筛"] a[href="/settings/profile"]') !== null`), 'link to the profile');
  assert.equal(await evaluate(`!!document.querySelector('#screening-excludedKeywords, #screening-experience-years')`), false, 'no separate coarse controls');
  assert(await evaluate(`!!document.querySelector('[role=region][aria-label="本地规则抽样检查"]')`), 'rule audit summary');
  assert(!(await evaluate(`document.querySelector('section[aria-label="第一轮：本地初筛"]').textContent`)).includes('Senior'), 'no level rules locally');
  await open();
  assert.equal(await evaluate(`document.querySelector('#screening-ai-prompt').value`), custom.aiPrompt);
  assert(await evaluate(`[...document.querySelectorAll('#screening-settings-editor details pre')].some(pre => pre.textContent.includes('ANY career level') && pre.textContent.includes('ROLE GUIDANCE'))`), 'fixed rules are shown read-only');
  const edited = custom.aiPrompt + '\nDo not reject merely for a nonstandard job title.';
  await fill('#screening-ai-prompt', edited);
  // Closing/reopening the panel preserves an unsaved draft.
  await evaluate(`${toggle}.click()`); await open();
  assert.equal(await evaluate(`document.querySelector('#screening-ai-prompt').value`), edited);
  await evaluate(`document.querySelector('form[aria-label="AI Prompt 设置"]').requestSubmit()`);
  await until(`document.querySelector('#screening-settings-editor [role=status]')?.textContent.includes('已保存')`, 'save prompt');
  assert.equal((await json('/api/ai/screening')).data.settings.aiPrompt, edited);
  await call('Page.reload'); await open(); assert.equal(await evaluate(`document.querySelector('#screening-ai-prompt').value`), edited);
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call('Page.navigate', { url: base + '/settings/screening' }); await open();
  const layout = await evaluate(`({width:innerWidth,scroll:document.documentElement.scrollWidth})`);
  assert(layout.scroll <= layout.width + 2, 'Editor must fit mobile screen: ' + JSON.stringify(layout));
  await evaluate(`[...document.querySelectorAll('#screening-settings-editor button')].find(b=>b.textContent==='恢复默认').click()`);
  assert.equal(await evaluate(`document.querySelector('#screening-ai-prompt').value`), (await json('/api/ai/screening')).data.defaults.aiPrompt);
  assert.equal(errors.length, 0, JSON.stringify(errors));
  console.log(JSON.stringify({ pass: true, promptOnly: true, staleConflict: true, firstRoundSummary: true, draftPreserved: true, reload: true, mobile: true, resetDraft: true }));
} finally {
  const current = (await json('/api/ai/screening')).data.settings;
  const restored = await patch({ aiPrompt: original.aiPrompt, profile: original.profile, version: current.version });
  assert.equal(restored.response.status, 200, 'Restore original screening settings');
  if (browser) await browser.close();
}
const after = (await json('/api/ai/status')).data;
assert.equal(after.dailyBudget.used, usage.dailyBudget.used); assert.deepEqual(after.usage, usage.usage);
console.log(JSON.stringify({ restored: true, paidAiRequestsAdded: 0 }));
