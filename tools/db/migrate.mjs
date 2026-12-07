// Apply pending D1 migrations to the local database (wrangler `d1 migrations apply`,
// tracked in the d1_migrations table).
//
//   npm run db:migrate                 apply pending migrations
//   npm run db:migrate -- --list       show applied / pending
//   npm run db:migrate -- --baseline   one-time: mark 0000–0013 as applied on a database
//                                      that was migrated by hand before this tool existed
//
// Stop the local site first, and back up .wrangler/state before the first run.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { projectRoot, runtimeRoot } from "../../scripts/wrangler-env.mjs";
import { LOCAL_D1, MIGRATIONS_DIR } from "../../scripts/local-bindings.mjs";

const args = process.argv.slice(2);
const state = path.resolve(projectRoot, process.env.JOB_RADAR_LOCAL_STATE_DIR || ".wrangler/state");
const migrationsDir = path.join(projectRoot, MIGRATIONS_DIR);
// Migrations applied manually (LOCAL_DEPLOY.md) before tracking existed.
const LEGACY_LAST = "0013_planner_posting_freshness.sql";

mkdirSync(runtimeRoot, { recursive: true });
const config = path.join(runtimeRoot, "wrangler.migrate.json");
writeFileSync(config, JSON.stringify({
  name: "job-radar",
  compatibility_date: "2026-05-15",
  d1_databases: [{ ...LOCAL_D1, migrations_dir: migrationsDir }],
}, null, 2));

const wrangler = path.join(projectRoot, "node_modules/wrangler/bin/wrangler.js");
function run(...rest) {
  return execFileSync(process.execPath, [wrangler, "d1", ...rest, "DB", "--local", "--config", config, "--persist-to", state],
    { cwd: projectRoot, encoding: "utf8", env: { ...process.env, CI: "1" }, stdio: ["ignore", "pipe", "inherit"] });
}
function query(sql) {
  const out = JSON.parse(run("execute", "--json", "--command", sql));
  return out.flatMap(r => r.results ?? []);
}

const tables = new Set(query("SELECT name FROM sqlite_master WHERE type='table'").map(r => r.name));
const tracked = tables.has("d1_migrations");
const populated = tables.has("sources");

if (args.includes("--baseline")) {
  if (tracked) { console.log("d1_migrations already exists; nothing to baseline."); process.exit(0); }
  if (!populated) { console.error("Empty database: run `npm run db:migrate` without --baseline."); process.exit(1); }
  const legacy = readdirSync(migrationsDir).filter(f => f.endsWith(".sql") && f <= LEGACY_LAST).sort();
  query(`CREATE TABLE IF NOT EXISTS d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);`
    + legacy.map(name => `INSERT OR IGNORE INTO d1_migrations(name) VALUES ('${name}');`).join(""));
  console.log(`Marked ${legacy.length} legacy migrations as applied (through ${LEGACY_LAST}).`);
  process.exit(0);
}

if (populated && !tracked) {
  console.error("This database was migrated by hand and has no d1_migrations table.\n"
    + "Back up .wrangler/state, then run: npm run db:migrate -- --baseline");
  process.exit(1);
}

process.stdout.write(run("migrations", args.includes("--list") ? "list" : "apply"));
