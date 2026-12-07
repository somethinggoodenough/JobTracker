// Run SQL against the local D1 database through wrangler (shared by db tools).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { projectRoot, runtimeRoot } from "../dev/wrangler-env.mjs";
import { LOCAL_D1, MIGRATIONS_DIR } from "../dev/local-bindings.mjs";

export function localD1() {
  const state = path.resolve(projectRoot, process.env.JOB_RADAR_LOCAL_STATE_DIR || ".wrangler/state");
  mkdirSync(runtimeRoot, { recursive: true });
  const config = path.join(runtimeRoot, "wrangler.migrate.json");
  writeFileSync(config, JSON.stringify({
    name: "job-radar",
    compatibility_date: "2026-05-15",
    d1_databases: [{ ...LOCAL_D1, migrations_dir: path.join(projectRoot, MIGRATIONS_DIR) }],
  }, null, 2));
  const wrangler = path.join(projectRoot, "node_modules/wrangler/bin/wrangler.js");
  const run = (...rest) => execFileSync(process.execPath, [wrangler, "d1", ...rest, "DB", "--local", "--config", config, "--persist-to", state],
    { cwd: projectRoot, encoding: "utf8", env: { ...process.env, CI: "1" }, stdio: ["ignore", "pipe", "inherit"], maxBuffer: 256 * 1024 * 1024 });
  return {
    run,
    query: sql => JSON.parse(run("execute", "--json", "--command", sql)).flatMap(r => r.results ?? []),
    executeFile: file => run("execute", "--file", file),
    scratchDir: runtimeRoot,
  };
}
