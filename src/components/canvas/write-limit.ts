import { resolveCapacity } from "kzkt/simulation/solver/node";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveResult } from "kzkt/simulation/output";

const REPLICAS_SPREAD_READS =
  "Replicas spread its reads, not its writes: every replica applies every write.";

/**
 * Why another replica does not move a datastore's break, for a store that takes writes and has a
 * replica for each shard or more. The component's own help for its shards says what does.
 */
export const findWriteLimitNote = (
  nodeId: string,
  design: Design,
  solution: SolveResult,
  writeRequestClassIds: ReadonlySet<string>,
  components: ReadonlyMap<string, ComponentDefinition>,
): string | undefined => {
  const node = design.nodes.find((candidate) => candidate.id === nodeId);
  const component = node === undefined ? undefined : components.get(node.componentId);
  const state = solution.nodes[nodeId];
  const isDatastore =
    node !== undefined && component?.archetype === "datastore" && state !== undefined;
  if (!isDatastore) return undefined;

  const hasWrites = Object.entries(state.byRequestClass ?? {}).some(
    ([requestClassId, rates]) => writeRequestClassIds.has(requestClassId) && rates.offeredRps > 0,
  );
  const { shards } = resolveCapacity(node, component).sharding;
  if (!hasWrites || state.replicas < shards) return undefined;

  const shardsParam = component.params.find((param) => param.key === "shards");
  return shardsParam?.help === undefined
    ? REPLICAS_SPREAD_READS
    : `${REPLICAS_SPREAD_READS} ${shardsParam.label}: ${shardsParam.help}`;
};
