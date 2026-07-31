import { type ComponentDef } from "@/engine/schema";

import { COMPONENT_DOCUMENTS } from "./registry.generated";
import { indexById, validateComponent } from "./registry-validate";

/**
 * The runtime registry. Reads the documents the build emitted and validates
 * them again with the canonical schema.
 *
 * Re-validating is not redundant work. It is what makes the generated module
 * untrusted input rather than a second source of truth — nothing downstream has
 * to care whether a `ComponentDef` came from a file, a fixture or a bundle,
 * because they all pass through the same Zod gate.
 */
export const loadComponentRegistry = (): Map<string, ComponentDef> =>
  indexById(
    Object.entries(COMPONENT_DOCUMENTS).map(([name, document]) =>
      validateComponent(document, `registry/components/${name}`),
    ),
  );

export { RegistryError } from "./registry-validate";
