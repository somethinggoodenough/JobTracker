import { baseUrl } from '../support/base-url.mjs';
// Pausing a source through the API: it is skipped by the next sync and can be resumed.
// Uses a throwaway local source; nothing is crawled from the internet.
import assert from "node:assert/strict";
import { createServer } from "node:http";

const base = baseUrl;
const call = async (path, init) => {
  const response = await fetch(base + path, { ...init, headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(120_000) });
  return { status: response.status, data: await response.json() };
};
const progress = await call("/api/sync/progress");
assert(!["running", "cancelling"].includes(progress.data.run?.status), "Run with sync idle and the scheduler stopped.");

let hits = 0;
const fixture = createServer((request, response) => { hits++; response.writeHead(200, { "content-type": "text/html" }); response.end("<html></html>"); });
await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
const created = await call("/api/sources", { method: "POST", body: JSON.stringify({ name: "pause fixture " + Date.now(), url: `http://127.0.0.1:${fixture.address().port}/careers`, adapter: "auto" }) });
assert.equal(created.status, 201, JSON.stringify(created.data));
const id = created.data.id;
try {
  const paused = await call(`/api/sources/${id}`, { method: "PATCH", body: JSON.stringify({ paused: true }) });
  assert.deepEqual(paused.data, { changed: 1, paused: true });
  const listed = (await call("/api/sources")).data.sources.find(source => source.id === id);
  assert.equal(listed.paused, 1);

  // Pause every other enabled source for the duration of this check so the sync stays local.
  const others = (await call("/api/sources")).data.sources.filter(source => source.id !== id && source.enabled && !source.paused).map(source => source.id);
  if (others.length) await call("/api/sources", { method: "PATCH", body: JSON.stringify({ ids: others, paused: true }) });
  try {
    await call("/api/sync", { method: "POST" });
    assert.equal(hits, 0, "a paused source must not be crawled");
    await call(`/api/sources/${id}`, { method: "PATCH", body: JSON.stringify({ paused: false }) });
    await call("/api/sync", { method: "POST" });
    assert.ok(hits > 0, "a resumed source is crawled again");
  } finally {
    if (others.length) await call("/api/sources", { method: "PATCH", body: JSON.stringify({ ids: others, paused: false }) });
  }
  const invalid = await call(`/api/sources/${id}`, { method: "PATCH", body: JSON.stringify({ paused: "yes" }) });
  assert.equal(invalid.status, 400);
  console.log(JSON.stringify({ pass: true, otherSourcesRestored: others.length }));
} finally {
  await fetch(`${base}/api/sources/${id}`, { method: "DELETE" });
  fixture.closeAllConnections(); fixture.close();
}
