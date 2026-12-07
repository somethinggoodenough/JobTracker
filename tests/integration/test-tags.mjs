import { baseUrl } from '../support/base-url.mjs';
// Technology tag filters on the jobs page: chips on cards add a filter (AND), the URL keeps
// it across reloads, and the list matches the API. Read-only: no test data is written.
import assert from "node:assert/strict";
import { startBrowser } from "../support/cdp-browser.mjs";

const base = baseUrl;
const api = async path => (await fetch(base + path)).json();
const facets = (await api("/api/jobs/tags")).tags;
if (facets.length < 2) { console.log(JSON.stringify({ skipped: "fewer than two tagged jobs in this database" })); process.exit(0); }
const [first, second] = facets;
const expected = (await api(`/api/jobs?tags=${first.key}`)).pagination.total;
const expectedBoth = (await api(`/api/jobs?tags=${first.key},${second.key}`)).pagination.total;
assert.equal(expected, first.count, "facet count equals the filtered total");

const browser = await startBrowser("tags-browser");
const errors = [];
try {
  const { targetId } = await browser.call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.call("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params = {}) => browser.call(method, params, sessionId);
  await page("Page.enable"); await page("Runtime.enable");
  browser.listeners.add(event => { if (event.sessionId === sessionId && event.method === "Runtime.exceptionThrown") errors.push(event.params.exceptionDetails.text); });
  const evaluate = async expression => {
    const result = await page("Runtime.evaluate", { expression, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const until = async (expression, label) => {
    for (let i = 0; i < 150; i++) { try { if (await evaluate(expression)) return; } catch { /* page navigating */ } await new Promise(r => setTimeout(r, 100)); }
    throw Error("Timed out: " + label + " · computed: " + await evaluate(totalShown).catch(e => e.message));
  };
  const totalShown = `Number((document.querySelector('section[aria-label="职位列表"]')?.textContent.match(/共 ([0-9]+) 个职位/) ?? [])[1])`;

  // A chip on a job card adds the tag filter and updates the URL.
  await page("Page.navigate", { url: base + "/" });
  await until(`!!document.querySelector('[aria-label="职位技术栈"] button')`, "job card tags");
  await evaluate(`[...document.querySelectorAll('[aria-label="职位技术栈"] button')].find(b => b.textContent === ${JSON.stringify(first.label)}).click()`);
  await until(`new URL(location.href).searchParams.get('tags') === ${JSON.stringify(first.key)}`, "tag in URL");
  await until(`${totalShown} === ${expected}`, "filtered total");

  // Reload keeps the filter; a second tag narrows to jobs having both.
  await page("Page.navigate", { url: `${base}/?tags=${first.key},${second.key}` });
  await until(`${totalShown} === ${expectedBoth}`, "two-tag total after reload");
  assert(await evaluate(`document.body.textContent.includes('需同时满足')`), "AND hint shown");
  assert.equal(errors.length, 0, errors.join("\n"));
  console.log(JSON.stringify({ pass: true, tag: first.label, total: expected, withSecond: second.label, totalBoth: expectedBoth }));
} finally {
  await browser.close?.();
}
