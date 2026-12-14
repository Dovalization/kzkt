import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES, SCENARIOS } from "kzkt/registry/loader";

/**
 * The one place the canvas reaches the registry: a re-export and nothing more, so that a change of
 * payload or source edits one file. ESLint forbids `kzkt/registry/loader` anywhere else under
 * `src/components/`. It is not a React context (`docs/roadmaps/interludes.md`).
 */
export const components = COMPONENT_REGISTRY;
export const rules = RULES;
export const scenarios = SCENARIOS;
export const registryVersion = REGISTRY_VERSION;
