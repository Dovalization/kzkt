import { resolveCapacity } from "kzkt/simulation/solver/node";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveResult } from "kzkt/simulation/output";

const REPLICAS_SPREAD_READS =
  "Replicas spread its reads, not its writes: every replica applies every write.";

export interface WriteLimitNote {
  note: string;
  /** The component's own help for its shards, which says what moves a write break. */
  shardsHelp?: { label: string; help: string } | undefined;
}

/**
 * Why another replica does not move a datastore's break, for a store that takes writes and has a
 * replica for each shard or more, and the shards help to show beside it as a line of its own.
 */
export const findWriteLimitNote = (
  nodeId: string,
  design: Design,
  solution: SolveResult,
  writeRequestClassIds: ReadonlySet<string>,
  components: ReadonlyMap<string, ComponentDefinition>,
): WriteLimitNote | undefined => {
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
  return {
    note: REPLICAS_SPREAD_READS,
    shardsHelp:
      shardsParam?.help === undefined
        ? undefined
        : { label: shardsParam.label, help: shardsParam.help },
  };
};
