// Run every browser/API integration check against a running local site.
//   npm run test:integration -- <base-url>   (use a dev instance, not your everyday one)
// They write and clean up test records; keep the scheduler paused and sync idle.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const base = process.argv[2] || process.env.JOB_RADAR_URL;
if (!base) { console.error("Usage: npm run test:integration -- <base-url>"); process.exit(2); }
const dir = new URL(".", import.meta.url);
const results = [];
for (const file of readdirSync(dir).filter(name => /^test-.*\.mjs$/.test(name)).sort()) {
  const run = spawnSync(process.execPath, ["--import", "tsx", new URL(file, dir).pathname.replace(/^\/([A-Za-z]:)/, "$1"), base],
    { stdio: "inherit", env: { ...process.env, JOB_RADAR_URL: base } });
  results.push([file, run.status === 0]);
}
for (const [file, ok] of results) console.log(`${ok ? "PASS" : "FAIL"} ${file}`);
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
