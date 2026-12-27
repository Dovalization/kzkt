import { toCanonicalDesignForm } from "kzkt/design/canonical-form";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition, RegistrySnapshot } from "kzkt/registry/component";
import type { SolveInput } from "kzkt/simulation/output";

/**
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
  // What a team switches off changes which issues count, and no figure.
  const { ignore: _ignore, ...solved } = design;
  const nodes = solved.nodes.map((node) => withoutNotes(withoutTextParams(node, components)));
  const edges = solved.edges.map(withoutNotes);
  const isUnchanged =
    nodes.every((node, index) => node === solved.nodes[index]) &&
    edges.every((edge, index) => edge === solved.edges[index]);
  return isUnchanged ? solved : { ...solved, nodes, edges };
};

/** Notes are text for people, and a solve never reads them (invariant 10). */
const withoutNotes = <Element extends { notes?: string | undefined }>(
  element: Element,
): Element => {
  if (element.notes === undefined) return element;
  const { notes, ...rest } = element;
  return rest as Element;
};

const toSolverWorkload = (workload: SolveInput["workload"]): unknown => ({
  rps: workload.rps,
  requestClasses: workload.requestClasses.map((requestClass) => ({
    id: requestClass.id,
    source: requestClass.entryNodeId,
    rate: requestClass.traffic,
    kind: requestClass.kind,
  })),
});

/** The design without what only names a thing. The figures of a node do not read it. */
const withoutNames = (design: Design): Design => {
  const { meta, groups, ...rest } = design;
  return {
    ...rest,
    title: "",
    nodes: design.nodes.map(({ label, owners, observed, ...node }) => node),
    edges: design.edges.map(({ label, ...edge }) => edge),
  };
};

/**
 * What the headroom ladder reads: the solve key without the traffic, which the ladder sets for
 * each rung, and without the names, which no rung figure reads.
 */
export function buildLadderInputKey(
  input: Omit<SolveInput, "trafficFactor">,
  components: ReadonlyMap<string, ComponentDefinition>,
): string {
  return JSON.stringify({
    design: toCanonicalDesignForm(withoutNames(toSolverDesign(input.design, components))),
    workload: toSolverWorkload(input.workload),
    registryVersion: input.registryVersion,
  });
}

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
