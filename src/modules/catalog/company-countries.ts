import countries from "./data/company-countries.json";

/** Employer names (and aliases) by headquarters country, for the "company country" filter. */
export const companyCountries: Record<"CN" | "US", string[]> = countries;
