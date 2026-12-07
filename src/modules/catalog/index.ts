// Static reference data: which companies/boards exist, how to crawl them, and where
// employers are based. The JSON lives in ./data; nothing else reads it directly.
// No dependencies on other modules.
export { companyProfile } from "./company-profile";
export { sourceRegistry, type RegistryEntry } from "./source-registry";
export { companyCountries } from "./company-countries";
export { isBuiltInBoard } from "./built-in-board";
