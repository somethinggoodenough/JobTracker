// Smoke test against a running local site: every page renders and every read API keeps
// its response structure. Structure = key names (values and nullability are data-dependent).
//
//   node tests/smoke/smoke.mjs http://127.0.0.1:4173            # compare with baseline
//   node tests/smoke/smoke.mjs http://127.0.0.1:4173 --update   # rewrite baseline
import { readFileSync, writeFileSync } from "node:fs";

const base = (process.argv[2] || "http://127.0.0.1:4173").replace(/\/$/, "");
const update = process.argv.includes("--update");
const baselineFile = new URL("./baseline.json", import.meta.url);

const pages = ["/", "/applications", "/resumes", "/settings/sources", "/settings/profile", "/settings/screening", "/settings/runs"];
const apis = [
  "/api/health",
  "/api/jobs?page=1",
  "/api/jobs?page=1&period=today",
  "/api/sources",
  "/api/sync/runs?page=1",
  "/api/sync/progress",
  "/api/ai/status",
  "/api/ai/settings",
  "/api/ai/screening",
  "/api/applications?page=1",
  "/api/applications/analytics",
  "/api/resumes?page=1",
];

/** Union of key paths, arrays collapsed to "[]". Depth-limited so free-form JSON blobs stay stable. */
function shape(value, prefix = "", out = new Set(), depth = 0) {
  if (depth > 3 || value === null || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    for (const item of value) shape(item, prefix + "[]", out, depth + 1);
    return out;
  }
  for (const [key, child] of Object.entries(value)) {
    const keyPath = prefix ? `${prefix}.${key}` : key;
    out.add(keyPath);
    shape(child, keyPath, out, depth + 1);
  }
  return out;
}

const result = { pages: {}, apis: {} };
const failures = [];
for (const page of pages) {
  const response = await fetch(base + page, { redirect: "manual" });
  const html = await response.text();
  result.pages[page] = response.status;
  if (response.status !== 200 || !/<html/i.test(html)) failures.push(`${page}: HTTP ${response.status}`);
}
for (const api of apis) {
  const response = await fetch(base + api);
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { failures.push(`${api}: not JSON (HTTP ${response.status})`); continue; }
  if (!response.ok) failures.push(`${api}: HTTP ${response.status} ${body?.error ?? ""}`);
  result.apis[api] = { status: response.status, keys: [...shape(body)].sort() };
}

if (update) {
  writeFileSync(baselineFile, JSON.stringify(result, null, 2) + "\n");
  console.log(`baseline written (${pages.length} pages, ${apis.length} APIs)`);
} else {
  const baseline = JSON.parse(readFileSync(baselineFile, "utf8"));
  for (const [api, expected] of Object.entries(baseline.apis)) {
    const actual = result.apis[api];
    if (!actual) continue;
    if (actual.status !== expected.status) failures.push(`${api}: status ${actual.status}, baseline ${expected.status}`);
    // Keys that exist only when data exists (e.g. empty list) are not failures; missing
    // keys are reported only when the parent is present in this response.
    const actualKeys = new Set(actual.keys);
    for (const key of expected.keys) {
      const parent = key.includes(".") ? key.slice(0, key.lastIndexOf(".")) : "";
      if (!actualKeys.has(key) && (parent === "" || actualKeys.has(parent))) failures.push(`${api}: missing key ${key}`);
    }
    for (const key of actual.keys) if (!expected.keys.includes(key)) failures.push(`${api}: new key ${key}`);
  }
}

if (failures.length) {
  console.error("smoke FAILED:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log(`smoke ok: ${pages.length} pages, ${apis.length} APIs`);
