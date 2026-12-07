import ResumeManager from "@/modules/resumes/ui/resume-manager";
import { parseTagFilter } from "@/shared/lib/tech-tags";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

export default async function ResumesRoute({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const tags = (await searchParams).tags;
  return <ResumeManager initialTags={parseTagFilter(Array.isArray(tags) ? tags[0] : tags)} />;
}
