import profiles from "./data/company-profiles.json";

/** Catalog entry (adapter, URL, account) for a company source, matched by source name. */
export function companyProfile(source: { name: string }) {
  return profiles.find((item) => item.name === source.name);
}
