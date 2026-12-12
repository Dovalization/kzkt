import { findIntegrityProblems } from "kzkt/design/integrity";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { ComponentDefinition } from "kzkt/registry/component";
import { Rule } from "kzkt/registry/rule";
import { Scenario } from "kzkt/scenario/scenario";
import { type z } from "zod";

/**
 * The registry trust boundary.
 *
 * Components and rules are data, not code — the engine hardcodes neither, so
 * this is the only place either one enters the process. Everything downstream
 * may assume a parsed `ComponentDefinition` or `Rule` is valid, because nothing else
 * can produce one.
 *
 * A malformed file fails here, loudly, naming the file and the field. It does
 * not fail lazily at solve time with a NaN three layers away from its cause.
 *
 * This module deliberately imports neither `yaml` nor the generated bundle: the
 * build script and the browser both need it, and each pulls in the other half.
 */

/**
 * One issue from one file, flattened for display.
 *
 * Zod's own formatting is shaped around a single value; ours has to lead with
 * the filename, because "which of the seven files is wrong" is the first thing
 * a contributor needs to know.
 */
const formatIssue = (issue: z.core.$ZodIssue): string => {
  const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
  return `  ${path}\n    ${issue.message}`;
};

export class RegistryError extends Error {
  constructor(filename: string, detail: string) {
    super(`${filename}\n${detail}`);
    this.name = "RegistryError";
  }
}

const parseWithSchema = <T>(schema: z.ZodType<T>, input: unknown, filename: string): T => {
  const result = schema.safeParse(input);

  if (!result.success) {
    throw new RegistryError(filename, result.error.issues.map(formatIssue).join("\n"));
  }

  return result.data;
};

export const parseComponent = (input: unknown, filename: string): ComponentDefinition =>
  parseWithSchema(ComponentDefinition, input, filename);

/**
 * Same gate, same failure shape. A rule is data too, and the reason it matters
 * here rather than in review is `Matcher`: a predicate that parses but cannot
 * match — an empty comparison, a matcher arm that no longer exists — produces a
 * rule that validates and then quietly never fires, which reads as coverage.
 */
export const parseRule = (input: unknown, filename: string): Rule =>
  parseWithSchema(Rule, input, filename);

/**
 * Same gate again. A scenario is data too — an `Objective.metric` outside the closed
 * five-value set, or a `difficulty` outside its three, would otherwise fail
 * silently wherever it is first read rather than at the boundary everything
 * else already fails at.
 */
export const parseScenario = (input: unknown, filename: string): Scenario =>
  parseWithSchema(Scenario, input, filename);

/**
 * Ids are how documents get named from elsewhere, so a collision is not a merge
 * conflict to resolve later — it makes the reference ambiguous. A design names a
 * component by id; a rule's `supersededBy` names another rule the same way.
 *
 * `source` rather than a hardcoded directory, because the message is the whole
 * value here and pointing a contributor at the wrong folder wastes the message.
 */
export const buildIndexById = <T extends { id: string }>(
  items: T[],
  source: string,
): Map<string, T> =>
  items.reduce((registry, item) => {
    if (registry.has(item.id)) {
      throw new Error(
        `${source}: duplicate id "${item.id}" — ids are how these get referenced, so they have to be unique`,
      );
    }

    return registry.set(item.id, item);
  }, new Map<string, T>());

/**
 * A starter's edges point at its own nodes, and its nodes name components that
 * exist.
 *
 * Neither question fits on the schema, for the reason `assertNoSupersessionCycle` does
 * not either: both need the component registry, which a Zod refinement has
 * nowhere to put. `assertDesignIntegrity` has asked them of every imported and
 * pasted design for eight phases and asked them of a starter nowhere, because a
 * starter is data the schema had already parsed.
 *
 * The gap is the one `Scenario`'s own `superRefine` exists to close, one field
 * over. A `source` naming no node injects no traffic and the solver answers a
 * confident zero; an EDGE naming no node is the same failure a hop later, and a
 * node naming a component that is not in the registry is worse — it reads as a
 * node with no capacity rather than as an error. Nothing throws, nothing warns,
 * and a branch of the design silently is not there.
 *
 * Cheap to leave unchecked while a starter was three nodes somebody could hold
 * in their head. Not cheap at nine.
 */
export const assertStarterIntegrity = (
  scenarios: readonly Scenario[],
  components: ReadonlyMap<string, ComponentDefinition>,
  source: string,
): void => {
  scenarios.forEach((scenario) => {
    // The seed rather than the starter, so the starterless branch is checked by
    // the same call: it projects to a lone entry node, which passes for the
    // reason it should.
    const problems = findIntegrityProblems(buildScenarioStarterDesign(scenario), components);
    if (problems.length === 0) return;

    throw new RegistryError(
      `${source}/${scenario.id}`,
      problems.map((problem) => `  ${problem.subject}\n    ${problem.detail}`).join("\n"),
    );
  });
};

/**
 * No rule may defer, directly or through a chain, back to itself.
 *
 * `supersededBy` suppresses a finding when the rule it names also fired, so two
 * rules each naming the other silence each other and the problem they were both
 * written to report goes unreported. That is the failure `code-style.md` singles
 * out as the harder one to notice: nothing appears, and nothing complains.
 *
 * Rejected here rather than worked around at evaluation time. A cycle is a
 * defect in the corpus, not a case the evaluator should hold an opinion about,
 * and a contributor should meet it while editing the file.
 *
 * A name must be a rule or a solver finding. A name that is neither suppresses
 * nothing, so a typo leaves the finding it meant to silence on screen with
 * nothing to say why, and the rule that was meant to defer never does.
 */
export const assertNoSupersessionCycle = (
  rules: readonly { id: string; supersededBy?: string[] | undefined }[],
  solverFindingIds: readonly string[],
  source: string,
): void => {
  const defersTo = new Map(rules.map((rule) => [rule.id, rule.supersededBy ?? []]));
  const knownIds = new Set([...defersTo.keys(), ...solverFindingIds]);

  rules.forEach((rule) => {
    const unknownName = (rule.supersededBy ?? []).find((name) => !knownIds.has(name));
    if (unknownName === undefined) return;
    throw new Error(
      `${source}: "${rule.id}" is superseded by "${unknownName}", which is neither a rule nor a finding of the solver, so it would never be suppressed.`,
    );
  });

  // `next === target` is tested BEFORE the visited guard. Seeding `seen` with
  // the starting rule — or checking the guard first — blocks the one edge that
  // closes the cycle, so every cycle reads as acyclic and the check passes
  // everything. The guard exists only to bound the walk, never to decide it.
  const reaches = (from: string, target: string, seen: ReadonlySet<string>): boolean =>
    (defersTo.get(from) ?? []).some((next) => {
      if (next === target) return true;
      if (!defersTo.has(next) || seen.has(next)) return false;
      return reaches(next, target, new Set([...seen, next]));
    });

  const cyclic = rules.find((rule) => reaches(rule.id, rule.id, new Set()));

  if (cyclic) {
    throw new Error(
      `${source}: "${cyclic.id}" is superseded by a rule that leads back to it — a cycle suppresses every finding on it, so the problem they describe goes unreported`,
    );
  }
};
