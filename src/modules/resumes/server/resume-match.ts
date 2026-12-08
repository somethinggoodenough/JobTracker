import type { MatchResume } from "@/modules/screening/domain/match";

/** Every resume with its technology tags, most recently updated first (input to bestResumeMatch). */
export async function matchResumes(db: D1Database): Promise<MatchResume[]> {
  const { results } = await db.prepare("SELECT id,name,version,tech_stack FROM resumes ORDER BY updated_at DESC,id DESC")
    .all<{ id: number; name: string; version: number; tech_stack: string }>();
  return results.map(row => {
    let skills: unknown[] = [];
    try { const parsed = JSON.parse(row.tech_stack); if (Array.isArray(parsed)) skills = parsed; } catch { /* malformed: no tags */ }
    return { id: row.id, name: row.name, version: row.version, skills };
  });
}
