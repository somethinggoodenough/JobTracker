import { filtersFromParams } from "@/modules/jobs/ui/filters";
import { loadDefaultView } from "./default-view";
import { JobsView } from "./views";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

/** Filters come from the URL here (server side), so the first render already matches it; without view parameters the saved default view applies. */
export default async function JobsRoute({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const job = Number(Array.isArray(params.job) ? params.job[0] : params.job);
  const defaultView = await loadDefaultView();
  return <JobsView initialFilters={filtersFromParams(params, defaultView)} defaultView={defaultView} initialJobId={Number.isSafeInteger(job) && job > 0 ? job : null} />;
}
