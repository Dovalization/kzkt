import { SOLVE_FINDING_CATALOGUE } from "kzkt/simulation/solver/solve";

import { COMPONENT_DOCUMENTS, RULE_DOCUMENTS, SCENARIO_DOCUMENTS } from "./generated";
import {
  assertNoSupersessionCycle,
  assertStarterIntegrity,
  buildIndexById,
  parseComponent,
  parseRule,
  parseScenario,
} from "./validate";

import type { ComponentDefinition } from "kzkt/registry/component";
import type { Rule } from "kzkt/registry/rule";
import type { Scenario } from "kzkt/scenario/scenario";

/**
 * The runtime registry. Reads the documents the build emitted and validates
 * them again with the canonical schema.
 *
 * Re-validating is not redundant work. It is what makes the generated module
 * untrusted input rather than a second source of truth — nothing downstream has
 * to care whether a `ComponentDefinition` came from a file, a fixture or a bundle,
 * because they all pass through the same Zod gate.
 */
export const buildComponentRegistry = (): Map<string, ComponentDefinition> =>
  buildIndexById(
    Object.entries(COMPONENT_DOCUMENTS).map(([name, document]) =>
      parseComponent(document, `registry/components/${name}`),
    ),
    "registry/components",
  );

/**
 * Rules come out as an array rather than a map, because nothing looks one up by
 * id — the matcher runs all of them. They still go through `buildIndexById` on the
 * way, for the duplicate check: `supersededBy` names a rule by id, so two rules
 * sharing one makes suppression ambiguous rather than merely untidy.
 *
 * Insertion order is file order, which the build sorts. Findings are ranked by
 * severity before anything is shown, so this order is not what a user sees —
 * but it is deterministic, and a rules list that reordered between runs would
 * break run history the same way an unseeded RNG would.
 */
export const buildRuleRegistry = (): Rule[] => {
  const rules = [
    ...buildIndexById(
      Object.entries(RULE_DOCUMENTS).map(([name, document]) =>
        parseRule(document, `registry/rules/${name}`),
      ),
      "registry/rules",
    ).values(),
  ];

  // The one check that needs every rule at once, so it cannot live on the
  // schema: a `supersededBy` cycle silences both ends, and silence is the
  // failure nobody notices.
  assertNoSupersessionCycle(
    rules,
    SOLVE_FINDING_CATALOGUE.map((finding) => finding.ruleId),
    "registry/rules",
  );

  return rules;
};

/**
 * Keyed by id like components, unlike rules — a scenario is looked up by the
 * one a design names in `scenarioId`, not walked in full the way the matcher
 * walks every rule.
 */
export const buildScenarioRegistry = (): Map<string, Scenario> =>
  buildIndexById(
    Object.entries(SCENARIO_DOCUMENTS).map(([name, document]) =>
      parseScenario(document, `registry/scenarios/${name}`),
    ),
    "registry/scenarios",
  );

/**
 * One shared instance, so every consumer gets the same `Map` identity. Called
 * per module it re-runs Zod over every component and hands back a distinct map,
 * which breaks any memo keyed on the registry. It is static for the life of the
 * bundle, so one validation pass is all there is.
 *
 * **Evaluating this module IS the runtime validation gate.** These three
 * constants run at import, so any module importing anything from here — even
 * just `REGISTRY_VERSION` — validates all three registries as a side effect,
 * and a malformed document fails during prerender rather than lazily at the
 * first solve with a NaN three layers from its cause.
 */
export const COMPONENT_REGISTRY: Map<string, ComponentDefinition> = buildComponentRegistry();

/** Same reasoning, same lifetime — static for the life of the bundle. */
export const RULES: Rule[] = buildRuleRegistry();

export const SCENARIOS: Map<string, Scenario> = buildScenarioRegistry();

// The one scenario check that needs a second registry, so it cannot live on the
// schema and cannot live inside `buildScenarioRegistry` either — that function
// takes no components, and giving it some would change twenty call sites to
// carry an argument only this line needs. A bare statement rather than a wrapper
// because evaluating this module IS the gate, which is the same reason the three
// constants above are not lazy.
assertStarterIntegrity([...SCENARIOS.values()], COMPONENT_REGISTRY, "registry/scenarios");

/**
 * A version tag for the solve cache. `solveKey` folds `registryVersion` into
 * the cache key precisely so a result invalidates when the registry changes —
 * a constant here would make the cache permanently blind to that.
 * FNV-1a rather than anything cryptographic, because this has to be a plain
 * synchronous value computable at module scope, and the only property that
 * matters is that it changes when the registry does.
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

/**
 * The version of the RULES, which is a different question and always was.
 *
 * Findings are not cached. They are **API**: `kzkt check`
 * fails somebody's build on them, and the first question a red pipeline raises
 * is whether the design got worse or the rules got stricter. A report carrying
 * only `REGISTRY_VERSION` cannot answer it, because a rule edit does not move
 * that number, on purpose.
 *
 * Scenarios are in neither. They seed a design and grade an attempt; nothing
 * about them reaches a solve or a finding.
 */
export const RULES_VERSION: string = fnv1a(JSON.stringify(RULE_DOCUMENTS));

export { RegistryError } from "./validate";
