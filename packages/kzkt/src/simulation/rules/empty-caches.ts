import { solveWithRetryStorm } from "kzkt/simulation/solver";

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
 * For each cache that calls something, the design with that cache empty, as after a restart or a
 * flush: it answers nothing, so what is behind it gets each read. One cache at a time, because a
 * CDN and the cache of an application do not restart together.
 */
export const buildColdCacheDesigns = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): readonly Design[] => {
  const callers = new Set(design.edges.map((edge) => edge.from.nodeId));

  return design.nodes
    .filter(
      (node) => callers.has(node.id) && components.get(node.componentId)?.archetype === "cache",
    )
    .map((cache) => ({
      ...design,
      nodes: design.nodes.map((node) =>
        node.id === cache.id ? { ...node, params: { ...node.params, hitRate: 0 } } : node,
      ),
    }));
};

/** The nodes that refuse requests with one cache empty. It costs one more solve for each cache. */
export const findRefusingWithoutCaches = (
  input: SolveInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): ReadonlySet<string> =>
  new Set(
    buildColdCacheDesigns(input.design, components).flatMap((design) =>
      Object.entries(
        solveWithRetryStorm({ ...input, design }, { components, shouldCheckBurst: false }).nodes,
      )
        .filter(([, state]) => REFUSING_STATUSES.has(state.loadStatus))
        .map(([nodeId]) => nodeId),
    ),
  );
