import profiles from "./data/company-profiles.json";
import registry from "./data/source-registry.json";

/**
 * True for repository-defined public boards (catalog entries, matched by name and URL).
 * Only these use the local Node crawl process; user-entered URLs stay in the Worker.
 */
export function isBuiltInBoard(source: { name: string; url: string }) {
  return [profiles, registry].some(list => list.some(item => item.name === source.name &&
    new URL(item.url).href.replace(/\/$/, "") === source.url.replace(/\/$/, "")));
}
