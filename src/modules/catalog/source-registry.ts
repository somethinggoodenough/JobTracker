import registry from "../../../data/source-registry.json";

/** Every known job source (company boards, community lists, ATS provider placeholders). */
export const sourceRegistry = registry;
export type RegistryEntry = (typeof registry)[number];
