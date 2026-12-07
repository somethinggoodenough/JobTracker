import { baseUrl } from '../support/base-url.mjs';
// "Needs follow-up": a stale application appears in the panel and the nav badge, and
// "remind me later" hides it. Creates one application from a job that has none and
// removes it afterwards.
import assert from "node:assert/strict";
import { startBrowser } from "../support/cdp-browser.mjs";

const base = baseUrl;
const call = async (path, init) => {
  const response = await fetch(base + path, { ...init, headers: { "content-type": "application/json" } });
  return { status: response.status, data: await response.json() };
};
const jobs = (await call("/api/jobs?page=1")).data.jobs.filter(job => !job.application_id);
if (!jobs.length) { console.log(JSON.stringify({ skipped: "no job without an application" })); process.exit(0); }
const created = await call("/api/applications", { method: "POST", body: JSON.stringify({ jobId: jobs[0].id }) });
assert.equal(created.status, 201, JSON.stringify(created.data));
const id = created.data.application.id;
const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString();
const browser = await startBrowser("follow-ups-browser");
try {
  const saved = await call(`/api/applications/${id}`, { method: "PATCH", body: JSON.stringify({
    resume: "", email: "", applied_at: tenDaysAgo, status: "applied", status_at: tenDaysAgo, version: created.data.application.version }) });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const listed = (await call("/api/applications/follow-ups")).data.followUps.find(item => item.id === id);
  assert.deepEqual({ reason: listed.reason, days: listed.days }, { reason: "no_response", days: 10 });

  const { targetId } = await browser.call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.call("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params = {}) => browser.call(method, params, sessionId);
  await page("Page.enable"); await page("Runtime.enable");
  const evaluate = async expression => {
    const result = await page("Runtime.evaluate", { expression, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const until = async (expression, label) => {
    for (let i = 0; i < 150; i++) { try { if (await evaluate(expression)) return; } catch { /* navigating */ } await new Promise(r => setTimeout(r, 100)); }
    throw Error("Timed out: " + label);
  };
  const row = `[...document.querySelectorAll('section[aria-label="需要跟进"] li')].find(li => li.querySelector('button[aria-label="打开 ${jobs[0].title.replaceAll('"', '\\"')} 的申请记录"]'))`;
  await page("Page.navigate", { url: base + "/applications" });
  await until(`!!(${row})`, "follow-up row");
  assert(await evaluate(`${row}.textContent.includes('10 天没有进展')`), "reason text");
  assert(await evaluate(`!!document.querySelector('nav [aria-label$="条需要跟进"]')`), "nav badge");
  await evaluate(`[...${row}.querySelectorAll('button')].find(b => b.textContent === '7 天后提醒').click()`);
  await until(`!(${row})`, "row hidden after snooze");
  const after = (await call("/api/applications/follow-ups")).data.followUps.some(item => item.id === id);
  assert.equal(after, false);
  console.log(JSON.stringify({ pass: true, reason: listed.reason, days: listed.days, snoozed: true }));
} finally {
  await fetch(`${base}/api/applications/${id}`, { method: "DELETE" });
  await browser.close();
}
