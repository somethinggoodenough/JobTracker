import { baseUrl } from '../support/base-url.mjs';
// Search preferences: API validation and version conflicts, list scope, health, and saving from
// /settings/profile in a browser. The original settings are restored at the end.
import assert from "node:assert/strict";
import { startBrowser } from "../support/cdp-browser.mjs";

const base = baseUrl;
const call = async (path, init) => {
  const response = await fetch(base + path, { ...init, headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(60_000) });
  return { status: response.status, data: await response.json() };
};
const progress = await call("/api/sync/progress");
assert(!["running", "cancelling"].includes(progress.data.run?.status), "Run with sync idle and the scheduler stopped.");
const original = (await call("/api/ai/screening")).data.settings;
assert(original?.profile, "GET /api/ai/screening returns the profile");
const patch = (changes, version) => call("/api/ai/screening", { method: "PATCH",
  body: JSON.stringify({ version, ...changes }) });
const current = async () => (await call("/api/ai/screening")).data.settings;

let browser;
try {
  // Validation and the shared version.
  for (const profile of [{ ...original.profile, countries: [] }, { ...original.profile, countries: ["CA"] }, { ...original.profile, retentionDays: 0 }, { ...original.profile, careerLevels: ["staff"] }, { ...original.profile, maxRequiredYears: 40 }, { ...original.profile, excludedKeywords: [""] }])
    assert.equal((await patch({ profile }, original.version)).status, 400, JSON.stringify(profile));
  const usOnly = { ...original.profile, countries: ["US"], careerLevels: ["internship", "new_grad", "junior"] };
  const saved = await patch({ profile: usOnly }, original.version);
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.deepEqual(saved.data.settings.profile.countries, ["US"]);
  assert.equal((await patch({ profile: original.profile }, original.version)).status, 409, "stale version is rejected");

  // The job list follows the scope: US-only never shows more jobs than the default scope.
  const listed = (await call("/api/jobs?freshness=published,new,uncertain,baseline")).data;
  assert(listed.jobs.every(job => job.classification?.countries?.includes("US")), "only US jobs are listed");
  const restored = await patch({ profile: original.profile }, saved.data.settings.version);
  assert.equal(restored.status, 200);
  const all = (await call("/api/jobs?freshness=published,new,uncertain,baseline")).data;
  assert(all.pagination.total >= listed.pagination.total);

  // Browser: change retention on /settings/profile and save.
  browser = await startBrowser("search-profile");
  const { targetId } = await browser.call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.call("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params = {}) => browser.call(method, params, sessionId);
  const errors = [];
  browser.listeners.add(m => { if (m.sessionId === sessionId && m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.text); });
  await page("Page.enable"); await page("Runtime.enable");
  const evaluate = async expression => {
    const result = await page("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  const until = async (expression, label) => {
    for (let i = 0; i < 150; i++) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 100)); }
    throw new Error("Timed out: " + label);
  };
  await page("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await page("Page.navigate", { url: base + "/settings/profile" });
  await until(`!!document.querySelector('#profile-retention') && document.querySelector('nav[aria-label="设置分类"] a[aria-current=page]')?.textContent.includes('求职偏好')`, "profile form");
  const target = original.profile.retentionDays === 9 ? 10 : 9;
  // React reads the value through the native setter + input event. Retry until hydration picks it up.
  await until(`(() => { const input = document.querySelector('#profile-retention');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '${target}');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return !!document.querySelector('section[aria-label="修改的影响"]'); })()`, "impact panel after an edit");
  assert(await evaluate(`document.querySelector('section[aria-label="修改的影响"]').textContent.includes('保留期')`), "impact explains the retention change");
  await evaluate(`document.querySelector('form[aria-label="求职偏好设置"] button[type=submit]').click()`);
  await until(`document.querySelector('form[aria-label="求职偏好设置"] [role=status]')?.textContent.includes('已保存')`, "saved notice");
  assert.equal((await current()).profile.retentionDays, target);
  assert.equal((await call("/api/health")).data.retentionDays, target, "health reports the profile retention");

  // First-round rules live here: keywords and the experience limit save with the profile.
  const form = `document.querySelector('form[aria-label="求职偏好设置"]')`;
  await evaluate(`${form}.querySelector('details').open = true`);
  await until(`(() => { const input = document.querySelector('#profile-excludedKeywords');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'unpaid\\ncontract');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const years = document.querySelector('#profile-max-years');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(years, '3');
    years.dispatchEvent(new Event('input', { bubbles: true }));
    return !!document.querySelector('section[aria-label="修改的影响"]'); })()`, "keyword and years edit");
  assert(await evaluate(`document.querySelector('section[aria-label="修改的影响"]').textContent.includes('AI')`), "impact explains the first-round change");
  await evaluate(`${form}.querySelector('button[type=submit]').click()`);
  await until(`${form}.querySelector('[role=status]')?.textContent.includes('已保存')`, "saved keywords");
  const withWords = await current();
  assert.deepEqual(withWords.profile.excludedKeywords, ["unpaid", "contract"]);
  assert.equal(withWords.profile.maxRequiredYears, 3);
  assert.deepEqual([withWords.coarse.excludedKeywords, withWords.coarse.maxRequiredYears], [["unpaid", "contract"], 3], "the derived first round follows");
  // Any level: the experience field disappears and the local level rules switch off.
  await evaluate(`[...${form}.querySelectorAll('input[name="level-mode"]')][1].click()`);
  await until(`!document.querySelector('#profile-max-years')`, "years field hidden for any level");
  assert(await evaluate(`${form}.textContent.includes('不按级别排除')`), "level note explains no local level rule");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ pass: true, validation: true, conflict: true, scope: { usOnly: listed.pagination.total, all: all.pagination.total }, browserSave: target, firstRound: true }));
} finally {
  await browser?.close();
  const latest = await current();
  const back = await patch({ profile: original.profile }, latest.version);
  assert.equal(back.status, 200, "restore original profile");
  console.log(JSON.stringify({ restored: true }));
}
