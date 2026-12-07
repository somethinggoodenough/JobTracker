import { parseTagFilter, techTags } from "@/shared/lib/tech-tags";

/** Replace a resume's normalized tags (resume_tags) with those of `techStack`. */
export async function writeResumeTags(db: D1Database, resumeId: number, techStack: unknown[]) {
  const tags = techTags(techStack);
  await db.batch([
    db.prepare("DELETE FROM resume_tags WHERE resume_id=?1").bind(resumeId),
    ...tags.map(tag => db.prepare("INSERT INTO resume_tags(resume_id,tag_key,label) VALUES(?1,?2,?3)").bind(resumeId, tag.key, tag.label)),
  ]);
}

/**
 * SQL condition: the resume has every tag in `?tags=` (AND). Placeholders are numbered from
 * `firstIndex`; returns the condition and its bindings.
 */
export function resumeTagCondition(tagParam: string | null, firstIndex: number) {
  const keys = parseTagFilter(tagParam);
  return {
    sql: keys.map((_, i) => `EXISTS (SELECT 1 FROM resume_tags rt WHERE rt.resume_id=resumes.id AND rt.tag_key=?${firstIndex + i})`).join(" AND ") || "1=1",
    bindings: keys,
  };
}

/** Every tag in the library with how many resumes carry it. */
export async function resumeTagFacets(db: D1Database) {
  const { results } = await db.prepare(`SELECT tag_key AS key, MIN(label) AS label, COUNT(*) AS count
    FROM resume_tags GROUP BY tag_key ORDER BY count DESC, label`).all<{ key: string; label: string; count: number }>();
  return results;
}
