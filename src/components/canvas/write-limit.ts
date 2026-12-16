import { resolveCapacity } from "kzkt/simulation/solver/node";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveResult } from "kzkt/simulation/output";

/** One answer to "what moves this break?": the lever, then what it does. */
export interface WriteLimitLine {
  lever: string;
  effect: string;
}

const MORE_REPLICAS: WriteLimitLine = {
  lever: "More replicas",
  effect: "spread its reads, not its writes: every replica applies every write.",
};

const MORE_SHARDS: WriteLimitLine = { lever: "More shards", effect: "spread its writes." };

export interface WriteLimitNote {
  replicas: WriteLimitLine;
  /** For a store with shards to set, with the component's own help for them. */
  shards?: (WriteLimitLine & { help: { label: string; help: string } }) | undefined;
}

/**
 * What more replicas and more shards each do to a datastore's break, for a store that takes writes
 * and has a replica for each shard or more.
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
    replicas: MORE_REPLICAS,
    shards:
      shardsParam?.help === undefined
        ? undefined
        : { ...MORE_SHARDS, help: { label: shardsParam.label, help: shardsParam.help } },
  };
};
