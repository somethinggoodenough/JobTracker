// Rebuild the derived tag tables (resume_tags, job_tags) from resumes.tech_stack and
// jobs.ai_analysis. Idempotent; db:migrate runs it after applying migrations.
//   node --import tsx tools/db/rebuild-tags.mjs
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { techTags } from "../../src/shared/lib/tech-tags.ts";
import { AI_POLICY } from "../../src/modules/screening/domain/classification.ts";

const quote = value => `'${String(value).replaceAll("'", "''")}'`;

/** `query(sql)` returns rows; `executeFile(path)` runs a SQL file. */
export function rebuildTags({ query, executeFile, scratchDir }) {
  const statements = ["DELETE FROM resume_tags;", "DELETE FROM job_tags;"];
  let resumeRows = 0, jobRows = 0;
  for (const { id, tech_stack } of query("SELECT id, tech_stack FROM resumes")) {
    let names = [];
    try { names = JSON.parse(tech_stack ?? "[]"); } catch { /* malformed: no tags */ }
    for (const tag of techTags(names)) { statements.push(`INSERT OR IGNORE INTO resume_tags(resume_id,tag_key,label) VALUES(${id},${quote(tag.key)},${quote(tag.label)});`); resumeRows++; }
  }
  const jobs = query(`SELECT id, json_extract(ai_analysis,'$.techStack') AS stack FROM jobs
    WHERE ai_policy=${quote(AI_POLICY)} AND json_extract(ai_analysis,'$.accepted')=1`);
  for (const { id, stack } of jobs) {
    let names = [];
    try { names = JSON.parse(stack ?? "[]").map(item => item?.name); } catch { /* malformed: no tags */ }
    for (const tag of techTags(names)) { statements.push(`INSERT OR IGNORE INTO job_tags(job_id,tag_key,label) VALUES(${id},${quote(tag.key)},${quote(tag.label)});`); jobRows++; }
  }
  const file = path.join(scratchDir, "rebuild-tags.sql");
  writeFileSync(file, statements.join("\n") + "\n");
  executeFile(file);
  return { resumeRows, jobRows };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { localD1 } = await import("./local-d1.mjs");
  const db = localD1();
  console.log("Rebuilt tags:", rebuildTags({ query: db.query, executeFile: db.executeFile, scratchDir: db.scratchDir }));
}
