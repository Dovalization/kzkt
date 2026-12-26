import { solve } from "kzkt/simulation/solver";

import type { Design } from "kzkt/design/design";
import type { LoadStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveInput } from "kzkt/simulation/output";

/** The statuses of a node that refuses requests because of its own size: its rate or its threads. */
export const REFUSING_STATUSES: ReadonlySet<LoadStatus> = new Set([
  "saturated",
  "shedding",
  "queueing",
]);

/**
 * The design with each cache empty, as after a restart or a flush: a cache answers nothing, so what
 * is behind it gets each read. Absent where the design has no cache.
 */
export const buildColdCacheDesign = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): Design | undefined => {
  const isCache = (componentId: string): boolean =>
    components.get(componentId)?.archetype === "cache";
  if (!design.nodes.some((node) => isCache(node.componentId))) return undefined;

  return {
    ...design,
    nodes: design.nodes.map((node) =>
      isCache(node.componentId) ? { ...node, params: { ...node.params, hitRate: 0 } } : node,
    ),
  };
};

/** The nodes that refuse requests with each cache empty. It costs one more solve. */
export const findRefusingWithoutCaches = (
  input: SolveInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): ReadonlySet<string> => {
  const design = buildColdCacheDesign(input.design, components);
  if (!design) return new Set();

  const { nodes } = solve({ ...input, design }, { components });
  return new Set(
    Object.entries(nodes)
      .filter(([, state]) => REFUSING_STATUSES.has(state.loadStatus))
      .map(([nodeId]) => nodeId),
  );
};
