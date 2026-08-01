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

/**
 * One shared instance for the client tree. `board.tsx`, `scene-provider.tsx`,
 * `solution-provider.tsx` and `inspector.tsx` each used to call
 * `loadComponentRegistry()` on their own, re-running Zod over every component
 * and producing a distinct `Map` identity per module. Computed once here
 * instead — the registry is static for the life of the bundle, so a second
 * validation pass catches nothing the first did not.
 */
export const CLIENT_REGISTRY: Map<string, ComponentDef> = loadComponentRegistry();

/**
 * A version tag for the solve cache. `solveKey` folds `registryVersion` into
 * the cache key precisely so a result invalidates when the registry changes —
 * a constant here would make the cache permanently blind to that.
 *
 * FNV-1a over the generated documents rather than `engine/content-hash.ts`'s
 * `crypto.subtle.digest`: that hash is Scene-shaped and async, and this needs
 * to be a plain synchronous value computable at module scope. Not
 * cryptographic and does not need to be — the only property that matters is
 * that it changes when the registry does, which a 32-bit hash gives cheaply.
 */
const fnv1a = (input: string): string =>
  (
    Array.from(input).reduce(
      (hash, char) => Math.imul(hash ^ char.charCodeAt(0), 0x01000193),
      0x811c9dc5,
    ) >>> 0
  )
    .toString(16)
    .padStart(8, "0");

export const REGISTRY_VERSION: string = fnv1a(JSON.stringify(COMPONENT_DOCUMENTS));

export { RegistryError } from "./registry-validate";
