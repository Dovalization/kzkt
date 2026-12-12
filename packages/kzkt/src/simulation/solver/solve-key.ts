import { toCanonicalDesignForm } from "kzkt/design/canonical-form";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition, RegistrySnapshot } from "kzkt/registry/component";
import type { SolveInput } from "kzkt/simulation/output";

/**
 * The solve cache key: design ⊕ workload ⊕ registry ⊕ traffic.
 *
 * A different question from `canonicalDesignForm`, which is why it is a
 * different string. That one answers *which design is this* and must not move
 * when the traffic slider does. This answers *have I computed this already*,
 * and has to include everything `solve` reads or the cache returns yesterday's
 * answer.
 *
 * `solve` is pure, which is the only reason a cache key is sound at all.
 */
/**
 * The same node with its text params dropped.
 *
 * Invariant 10: text never reaches the solver, and `buildBaseline` enforces
 * it. So two designs differing only in an "implementation notes" field have the
 * same answer, and a key that separates them is a guaranteed miss for no reason.
 * It was a real one — every keystroke in that textarea re-solved the design AND
 * the twenty-four points the history timeline re-derives.
 *
 * Returns the node itself when nothing was dropped, so the common case — no
 * notes written — allocates nothing.
 *
 * A node whose only param was a note keeps an empty `params`, which hashes
 * differently from one that never had any. That leaves a second cache entry for
 * an annotated design and is deliberately not worth omitting the key over: the
 * bug being fixed is a miss per KEYSTROKE, and every keystroke after the first
 * now lands on the same entry.
 *
 * Enum and boolean params are NOT dropped. The solver ignores them today only
 * because `buildBaseline` guards on `kind !== "number"`, which is a fact
 * about the implementation rather than a decision like invariant 10 — dropping
 * them would turn making an enum matter into a stale-cache bug.
 */
const withoutTextParams = (
  node: NodeInstance,
  components: ReadonlyMap<string, ComponentDefinition>,
): NodeInstance => {
  if (!node.params) return node;

  const textKeys = new Set(
    (components.get(node.componentId)?.params ?? [])
      .filter((spec) => spec.kind === "text")
      .map((spec) => spec.key),
  );
  const kept = Object.entries(node.params).filter(([key]) => !textKeys.has(key));
  if (kept.length === Object.keys(node.params).length) return node;

  return { ...node, params: Object.fromEntries(kept) };
};

const toSolverDesign = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): Design => {
  const nodes = design.nodes.map((node) => withoutTextParams(node, components));
  return nodes.every((node, index) => node === design.nodes[index]) ? design : { ...design, nodes };
};

/**
 * The workload as the SOLVER sees it — the same argument `toSolverDesign`
 * makes about text params, one field over.
 *
 * `label`, `color` and `payloadBytes` are the language layer's: nothing below
 * `toRequestClassEntryRates` reads any of them, so renaming a request class or recolouring
 * it produced a different key for an identical answer. `payloadBytes` is here
 * because no reader exists rather than because one was excluded, which is a
 * different fact and worth knowing if one ever appears.
 * scope-simulation-audit P5.
 */
const toSolverWorkload = (workload: SolveInput["workload"]): unknown => ({
  rps: workload.rps,
  requestClasses: workload.requestClasses.map((requestClass) => ({
    id: requestClass.id,
    source: requestClass.entryNodeId,
    rate: requestClass.traffic,
    kind: requestClass.kind,
  })),
});

export function solveKey(
  input: SolveInput,
  registrySnapshot: RegistrySnapshot,
  components: ReadonlyMap<string, ComponentDefinition>,
): string {
  return JSON.stringify({
    design: toCanonicalDesignForm(toSolverDesign(input.design, components)),
    workload: toSolverWorkload(input.workload),
    registryVersion: input.registryVersion,
    // Included, unlike in `canonicalDesignForm`: the same topology under twice
    // the traffic is a different answer.
    trafficFactor: input.trafficFactor ?? 1,
    registrySnapshot,
  });
}
