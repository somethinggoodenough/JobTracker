import { baseUrl } from '../support/base-url.mjs';
// Match score and interview rounds: a synthetic job and resume give a known match on the job
// card; "track with the recommended resume" preselects it; a round picked on the kanban is
// written to the timeline; the analytics tab shows the stage table. Every row is removed after.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { startBrowser } from "../support/cdp-browser.mjs";
import { AI_POLICY } from "../../src/modules/screening/domain/classification.ts";

const base = baseUrl;
const key = `match-test-${randomUUID()}`, url = `https://example.invalid/${key}`, now = new Date().toISOString();
const sql = value => `'${String(value).replaceAll("'", "''")}'`;
const analysis = { accepted: true, categories: ["backend_distributed"], careerLevel: "new_grad", countries: ["US"],
  techStack: [{ name: "golang" }, { name: "Rust" }, { name: "Kafka" }], roleEvidence: "", levelEvidence: "", locationEvidence: "", reason: "fixture" };
function execute(command) {
  execFileSync(process.execPath, ["--import", "./tools/dev/wrangler-env.mjs", "./node_modules/wrangler/bin/wrangler.js", "d1", "execute", "DB", "--local",
    "--config", "dist/server/wrangler.json", "--persist-to", ".wrangler/state", "--command", command], { stdio: ["ignore", "pipe", "pipe"], timeout: 60000 });
}
const call = async (path, method = "GET", body) => {
  const response = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  return { status: response.status, data: await response.json() };
};
const progress = await call("/api/sync/progress");
assert(!["running", "cancelling"].includes(progress.data.run?.status), "Run with sync idle.");

let browser, resumeId, applicationId;
try {
  execute(`INSERT INTO sources(name,url,adapter,enabled) VALUES(${sql(key)},${sql(url)},'jsonld',0);
    INSERT INTO jobs(source_id,source_external_key,dedupe_key,canonical_url,apply_url,company,title,location,description,posted_at,publication_verified,first_seen_at,last_seen_at,updated_at,ai_policy,ai_analysis)
    SELECT id,${sql(key)},${sql(key)},${sql(url)},${sql(url)},${sql(key)},'Match test role','New York','Go, Rust and Kafka',${sql(now)},1,${sql(now)},${sql(now)},${sql(now)},${sql(AI_POLICY)},${sql(JSON.stringify(analysis))} FROM sources WHERE url=${sql(url)};`);
  const resume = await call("/api/resumes", "POST", { name: key + " resume", target_role: "Backend", tech_stack: ["Go", "rust"], content: "" });
  assert.equal(resume.status, 201, JSON.stringify(resume.data));
  resumeId = resume.data.resume.id;

  // API: the job carries its best match; sort=match is accepted.
  const job = (await call("/api/jobs?q=" + encodeURIComponent(key))).data.jobs[0];
  assert(job, "fixture job listed");
  assert.equal(job.match?.score, 67);
  assert.deepEqual(job.match.missing, ["Kafka"]);
  assert(job.match.resume.id === resumeId || job.match.score >= 67, "fixture resume (or an equally good one) is recommended");
  const sorted = await call("/api/jobs?sort=match&q=" + encodeURIComponent(key));
  assert.equal(sorted.status, 200);
  assert.equal(sorted.data.sort, "match");
  assert.equal(sorted.data.jobs[0].id, job.id);

  browser = await startBrowser("match-rounds");
  const { targetId } = await browser.call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.call("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params = {}) => browser.call(method, params, sessionId);
  const errors = [];
  browser.listeners.add(m => { if (m.sessionId === sessionId && m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.text); });
  await page("Page.enable"); await page("Runtime.enable");
  await page("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  const evaluate = async expression => {
    const result = await page("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const until = async (expression, label) => {
    for (let i = 0; i < 150; i++) { try { if (await evaluate(expression)) return; } catch { /* navigating */ } await new Promise(r => setTimeout(r, 100)); }
    throw new Error("Timed out: " + label);
  };

  // Job card and detail show the match; tracking from the detail preselects the recommended resume.
  await page("Page.navigate", { url: `${base}/?q=${encodeURIComponent(key)}&job=${job.id}` });
  await until(`document.querySelector('[data-job-id="${job.id}"]')?.textContent.includes('匹配 67%')`, "match badge on the card");
  await until(`!!document.querySelector('aside [aria-label="简历匹配"]')`, "match panel in the detail");
  assert(await evaluate(`document.querySelector('aside [aria-label="简历匹配"]').textContent.includes('Kafka')`), "missing skill listed");
  await until(`(() => { const b = [...document.querySelectorAll('aside button')].find(b => b.textContent.includes('用推荐简历加入申请')); if (b) b.click(); return !!b; })()`, "track button");
  await until(`!!document.querySelector('[data-job-id="${job.id}"] button[aria-label^="编辑"]')`, "job marked as tracked");
  const tracked = (await call("/api/jobs?q=" + encodeURIComponent(key))).data.jobs[0];
  applicationId = tracked.application_id;
  assert(applicationId, "application created");
  let detail = (await call(`/api/applications/${applicationId}`)).data;
  assert.equal(detail.application.resume_id, job.match.resume.id, "recommended resume preselected");
  assert.equal(detail.application.resume_snapshot?.version, job.match.resume.version);

  // Move to interview by API, then choose a round on the kanban.
  const moved = await call(`/api/applications/${applicationId}`, "PATCH", { resume: "", email: "", applied_at: now, status: "interview",
    status_at: new Date().toISOString(), version: detail.application.version });
  assert.equal(moved.status, 200, JSON.stringify(moved.data));
  const roundSelect = `document.querySelector('[data-application-id="${applicationId}"] select[aria-label$="的面试轮次"]')`;
  await page("Page.navigate", { url: base + "/applications" });
  await until(`!!${roundSelect}`, "round select on the kanban card");
  await until(`(() => { const s = ${roundSelect}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '二面');
    s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`, "pick round");
  for (let i = 0; i < 100; i++) {
    detail = (await call(`/api/applications/${applicationId}`)).data;
    if (detail.application.stage_detail === "二面") break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.equal(detail.application.stage_detail, "二面");
  const last = detail.history.at(-1);
  assert.deepEqual([last.status, last.detail], ["interview", "二面"], "round written to the timeline");
  assert.equal(detail.history.filter(event => event.status === "interview").length, 2, "a round change adds an event");
  // Leaving the interview stage clears the round; a round outside interviews is rejected.
  assert.equal((await call(`/api/applications/${applicationId}`, "PATCH", { resume: "", email: "", applied_at: now, status: "oa", status_at: new Date().toISOString(), stage_detail: "一面", version: detail.application.version })).status, 400);
  const oa = await call(`/api/applications/${applicationId}`, "PATCH", { resume: "", email: "", applied_at: now, status: "oa", status_at: new Date().toISOString(), version: detail.application.version });
  assert.equal(oa.status, 200);
  assert.equal(oa.data.application.stage_detail, null);

  // Analytics tab renders the stage table and flow without errors.
  await evaluate(`[...document.querySelectorAll('[aria-label="申请页面视图"] button')].find(b => b.textContent.includes('数据分析')).click()`);
  await until(`!!document.querySelector('section[aria-label="阶段转化"] table') && !!document.querySelector('svg[aria-label="申请流向图"]')`, "stage analytics");
  assert(await evaluate(`document.querySelector('section[aria-label="阶段转化"]').textContent.includes('笔试 / OA')`), "OA stage row");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ pass: true, matchScore: job.match.score, preselectedResume: true, kanbanRound: "二面", analytics: true }));
} finally {
  await browser?.close();
  if (applicationId) await call(`/api/applications/${applicationId}`, "DELETE");
  if (resumeId) { const r = await call("/api/resumes/" + resumeId); if (r.status === 200) await call("/api/resumes/" + resumeId, "DELETE", { version: r.data.resume.version }); }
  execute(`DELETE FROM applications WHERE canonical_url=${sql(url)};DELETE FROM jobs WHERE canonical_url=${sql(url)};DELETE FROM sources WHERE url=${sql(url)};`);
}
