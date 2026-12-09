// Server-side loader for the homepage (a page component may not import platform code itself).
import { getD1 } from "@/platform/cloudflare/bindings";
import { defaultJobView } from "@/modules/jobs";

/** The saved default view, read when the page renders so the first render already uses it. */
export const loadDefaultView = () => defaultJobView(getD1());
