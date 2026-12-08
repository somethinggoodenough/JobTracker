import { techTags } from "@/shared/lib/tech-tags";

/**
 * Skill match between a JD and a resume (v1): the share of the JD's technologies that the
 * resume lists, after alias normalization (src/shared/lib/tech-tags.ts). AI does not tell
 * required skills from nice-to-have ones, so every JD skill counts the same.
 * Shared by the job list (before applying) and the application analytics (at apply time).
 */
export type SkillMatch = { score: number; matched: string[]; missing: string[] };
export type MatchResume = { id: number; name: string; version: number; skills: readonly unknown[] };
export type ResumeMatch = SkillMatch & { resume: { id: number; name: string; version: number } };

/** 0–100, or null when the JD lists no technologies (nothing to compare). Labels use the JD's spelling. */
export function skillMatch(jdSkills: readonly unknown[], resumeSkills: readonly unknown[]): SkillMatch | null {
  const jd = techTags([...jdSkills]);
  if (!jd.length) return null;
  const have = new Set(techTags([...resumeSkills]).map(tag => tag.key));
  const matched = jd.filter(tag => have.has(tag.key)).map(tag => tag.label);
  const missing = jd.filter(tag => !have.has(tag.key)).map(tag => tag.label);
  return { score: Math.round(matched.length / jd.length * 100), matched, missing };
}

/**
 * The resume that covers the most of the JD. Ties keep the earlier resume in `resumes`
 * (callers pass the most recently updated first). Null when the JD has no skills or no
 * resume has any tags.
 */
export function bestResumeMatch(jdSkills: readonly unknown[], resumes: readonly MatchResume[]): ResumeMatch | null {
  let best: ResumeMatch | null = null;
  for (const resume of resumes) {
    if (!resume.skills.length) continue;
    const match = skillMatch(jdSkills, resume.skills);
    if (!match) return null;
    if (!best || match.score > best.score) best = { ...match, resume: { id: resume.id, name: resume.name, version: resume.version } };
  }
  return best;
}

/** Analytics buckets for "match vs outcome". */
export const MATCH_BUCKETS = [
  { key: "low", label: "<40", min: 0, max: 40 },
  { key: "mid", label: "40–70", min: 40, max: 70 },
  { key: "high", label: "≥70", min: 70, max: 101 },
] as const;
export type MatchBucket = typeof MATCH_BUCKETS[number]["key"];
export function matchBucket(score: number): MatchBucket {
  return MATCH_BUCKETS.find(bucket => score >= bucket.min && score < bucket.max)?.key ?? "high";
}

/** Names of the technologies in an AI analysis `techStack` ([{ name }]). */
export function jdSkillNames(techStack: unknown): string[] {
  return Array.isArray(techStack) ? techStack.map(item => (item as { name?: unknown } | null)?.name).filter((name): name is string => typeof name === "string") : [];
}
