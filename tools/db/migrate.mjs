// Apply pending D1 migrations to the local database (wrangler `d1 migrations apply`,
// tracked in the d1_migrations table).
//
//   npm run db:migrate                 apply pending migrations
//   npm run db:migrate -- --list       show applied / pending
//   npm run db:migrate -- --baseline   one-time: mark 0000–0013 as applied on a database
//                                      that was migrated by hand before this tool existed
//
// Stop the local site first, and back up .wrangler/state before the first run.
import { readdirSync } from "node:fs";
import path from "node:path";
import { projectRoot } from "../dev/wrangler-env.mjs";
import { MIGRATIONS_DIR } from "../dev/local-bindings.mjs";
import { localD1 } from "./local-d1.mjs";
import { rebuildTags } from "./rebuild-tags.mjs";

const args = process.argv.slice(2);
// Migrations applied manually (LOCAL_DEPLOY.md) before tracking existed.
const LEGACY_LAST = "0013_planner_posting_freshness.sql";
const migrationsDir = path.join(projectRoot, MIGRATIONS_DIR);
const { run, query } = localD1();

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

if (args.includes("--list")) { process.stdout.write(run("migrations", "list")); process.exit(0); }
process.stdout.write(run("migrations", "apply"));
// Derived data that SQL migrations cannot compute (normalized technology tags).
const db = localD1();
console.log("Rebuilt tags:", rebuildTags({ query: db.query, executeFile: db.executeFile, scratchDir: db.scratchDir }));
