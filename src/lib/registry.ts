import { type ComponentDef, type Rule } from "@/engine/schema";

import { COMPONENT_DOCUMENTS, RULE_DOCUMENTS } from "./registry.generated";
import { checkSupersession, indexById, validateComponent, validateRule } from "./registry-validate";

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
    "registry/components",
  );

/**
 * Rules come out as an array rather than a map, because nothing looks one up by
 * id — the matcher runs all of them. They still go through `indexById` on the
 * way, for the duplicate check: `supersededBy` names a rule by id, so two rules
 * sharing one makes suppression ambiguous rather than merely untidy.
 *
 * Insertion order is file order, which the build sorts. Findings are ranked by
 * severity before anything is shown, so this order is not what a reader sees —
 * but it is deterministic, and a rules list that reordered between runs would
 * break run history the same way an unseeded RNG would.
 */
export const loadRuleRegistry = (): Rule[] => {
  const rules = [
    ...indexById(
      Object.entries(RULE_DOCUMENTS).map(([name, document]) =>
        validateRule(document, `registry/rules/${name}`),
      ),
      "registry/rules",
    ).values(),
  ];

  // The one check that needs every rule at once, so it cannot live on the
  // schema: a `supersededBy` cycle silences both ends, and silence is the
  // failure nobody notices.
  checkSupersession(rules, "registry/rules");

  return rules;
};

/**
 * One shared instance for the client tree. `board.tsx`, `scene-provider.tsx`,
 * `solution-provider.tsx` and `inspector.tsx` each used to call
 * `loadComponentRegistry()` on their own, re-running Zod over every component
 * and producing a distinct `Map` identity per module. Computed once here
 * instead — the registry is static for the life of the bundle, so a second
 * validation pass catches nothing the first did not.
 */
export const CLIENT_REGISTRY: Map<string, ComponentDef> = loadComponentRegistry();

/** Same reasoning, same lifetime — static for the life of the bundle. */
export const CLIENT_RULES: Rule[] = loadRuleRegistry();

/**
 * A version tag for the solve cache. `solveKey` folds `registryVersion` into
 * the cache key precisely so a result invalidates when the registry changes —
 * a constant here would make the cache permanently blind to that.
 *
 * **Components only, deliberately.** Rules run beside `solve()` and cannot
 * change a number, so folding them in would invalidate every cached solve
 * because someone fixed a typo in a `message`. The key answers "have I computed
 * this already", and a rule edit does not change the answer. If findings are
 * ever cached in their own right they need their own version, not a share of
 * this one.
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
