import { baseUrl } from '../support/base-url.mjs';
// Crawl settings (/settings/profile) and the homepage scope: API validation and version conflicts,
// the default view API, changing the scope on the homepage and saving it as the default, and saving
// crawl settings in a browser. The original settings and view are restored at the end.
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
assert(original?.profile, "GET /api/ai/screening returns the crawl settings");
const originalView = (await call("/api/jobs/view")).data.view;
assert(originalView, "GET /api/jobs/view returns the default view");
const patch = (changes, version) => call("/api/ai/screening", { method: "PATCH", body: JSON.stringify({ version, ...changes }) });
const putView = view => call("/api/jobs/view", { method: "PUT", body: JSON.stringify(view) });
const current = async () => (await call("/api/ai/screening")).data.settings;

let browser;
try {
  // Crawl settings: validation (old scope fields are rejected) and the shared version.
  for (const profile of [{ ...original.profile, countries: ["US"] }, { ...original.profile, retentionDays: 0 }, { ...original.profile, excludedKeywords: [""] }])
    assert.equal((await patch({ profile }, original.version)).status, 400, JSON.stringify(profile));
  const saved = await patch({ profile: { ...original.profile, excludedKeywords: ["unpaid"] } }, original.version);
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.deepEqual(saved.data.settings.coarse.excludedKeywords, ["unpaid"], "the local rules follow");
  assert.equal((await patch({ profile: original.profile }, original.version)).status, 409, "stale version is rejected");
  assert.equal((await patch({ profile: original.profile }, saved.data.settings.version)).status, 200);

  // Default view API.
  for (const view of [{ ...originalView, levels: ["staff"] }, { ...originalView, maxYears: 99 }, { ...originalView, extra: 1 }])
    assert.equal((await putView(view)).status, 400, JSON.stringify(view));
  const usJunior = { countries: ["US"], levels: ["junior"], categories: [], maxYears: 2, hideRestricted: true };
  assert.deepEqual((await putView(usJunior)).data.view, usJunior);
  // The list follows the view parameters; without them every job is listed.
  const scoped = (await call("/api/jobs?countries=US&levels=junior&maxYears=2&restricted=hide")).data;
  assert(scoped.jobs.every(job => job.classification?.countries?.includes("US") && job.classification?.careerLevel === "junior"), "only US junior jobs");
  const all = (await call("/api/jobs")).data;
  assert(all.pagination.total >= scoped.pagination.total);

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
    for (let i = 0; i < 150; i++) { try { if (await evaluate(expression)) return; } catch { /* navigating */ } await new Promise(r => setTimeout(r, 100)); }
    throw new Error("Timed out: " + label);
  };
  await page("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  // Click a scope-bar button until `done` holds (retries cover clicks before hydration).
  const clickUntil = (text, done, label) => until(`(() => { if (${done}) return true;
    [...(document.querySelector('[role=region][aria-label="显示范围"]')?.querySelectorAll('button') ?? [])].find(b => b.textContent.includes('${text}'))?.click();
    return false; })()`, label);

  // Homepage: the saved default view is applied; widen the levels and save as the default.
  const bar = `document.querySelector('[role=region][aria-label="显示范围"]')`;
  await page("Page.navigate", { url: base + "/" });
  await until(`${bar}?.firstElementChild.textContent === '默认范围' && ${bar}.textContent.includes('美国') && ${bar}.textContent.includes('初级')`, "default view applied");
  assert.equal(await evaluate("location.search"), "", "the default view is not repeated in the URL");
  // Retry the click until hydration has attached the handler.
  await until(`(() => { if (!document.querySelector('[role=group][aria-label="职业级别"]')) document.querySelector('button[aria-label="职业级别"]').click();
    return !!document.querySelector('[role=group][aria-label="职业级别"]'); })()`, "level options");
  await evaluate(`[...document.querySelectorAll('[role=group][aria-label="职业级别"] button')][0].click()`); // all levels
  await until(`${bar}.firstElementChild.textContent === '当前范围' && ${bar}.textContent.includes('全部级别') && location.search.length > 0`, "scope changed");
  await clickUntil('保存为默认', `${bar}.firstElementChild.textContent === '默认范围'`, "saved as default");
  assert.deepEqual((await call("/api/jobs/view")).data.view, { ...usJunior, levels: [] });
  await page("Page.reload");
  await until(`${bar}?.firstElementChild.textContent === '默认范围' && ${bar}.textContent.includes('全部级别')`, "default view after reload");
  // "Show all" widens everything; "restore default" comes back.
  await clickUntil('查看全部', `${bar}.firstElementChild.textContent === '当前范围' && location.search.includes('view=all')`, "show all");
  await clickUntil('恢复默认范围', `${bar}.firstElementChild.textContent === '默认范围' && location.search === ''`, "restore default");

  // Crawl settings page: change retention and keywords, save.
  await page("Page.navigate", { url: base + "/settings/profile" });
  await until(`!!document.querySelector('#profile-retention') && document.querySelector('nav[aria-label="设置分类"] a[aria-current=page]')?.textContent.includes('抓取设置')`, "crawl settings form");
  const target = original.profile.retentionDays === 9 ? 10 : 9;
  await until(`(() => { const input = document.querySelector('#profile-retention');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '${target}');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return !!document.querySelector('section[aria-label="修改的影响"]'); })()`, "impact panel after an edit");
  assert(await evaluate(`document.querySelector('section[aria-label="修改的影响"]').textContent.includes('保留期')`), "impact explains the retention change");
  await evaluate(`document.querySelector('form[aria-label="抓取设置"] button[type=submit]').click()`);
  await until(`document.querySelector('form[aria-label="抓取设置"] [role=status]')?.textContent.includes('已保存')`, "saved notice");
  assert.equal((await current()).profile.retentionDays, target);
  assert.equal((await call("/api/health")).data.retentionDays, target, "health reports the retention");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ pass: true, validation: true, conflict: true, viewApi: true, homepageDefaultView: true, showAll: true, crawlSettingsSave: target }));
} finally {
  await browser?.close();
  const latest = await current();
  assert.equal((await patch({ profile: original.profile }, latest.version)).status, 200, "restore crawl settings");
  assert.equal((await putView(originalView)).status, 200, "restore default view");
  console.log(JSON.stringify({ restored: true }));
}
