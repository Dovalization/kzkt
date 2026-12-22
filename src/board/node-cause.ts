import { isFailingBehindItsStatus, MIN_SKEW_RATIO } from "./node-figures";

import type { Design } from "kzkt/design/design";
import type { MainErrorSource } from "kzkt/simulation/figure-sources";
import type { NodeState } from "kzkt/simulation/output";

/** Why a node has the status that the board gives it. */
export type NodeCause =
  | { kind: "waits-on"; nodeId: string }
  | { kind: "hot-shard" }
  | { kind: "errors"; source: MainErrorSource };

interface NodeCauseInput {
  state: NodeState;
  edges: Design["edges"];
  /** Where the component starts to shed, as a share of its capacity. */
  shedAbove: number;
  mainErrorSource: MainErrorSource | undefined;
}

/** A store that an even key would leave with room: one shard is at the limit, and not the store. */
const isOneShardFull = (state: NodeState, shedAbove: number): boolean => {
  const skewPenalty = state.skewPenalty ?? 1;
  return skewPenalty >= MIN_SKEW_RATIO && state.utilisation / skewPenalty <= shedAbove;
};

/**
 * The one cause under a node's status, or nothing where the figure beside it is the whole reason.
 *
 * The cause explains the word that the board shows. A loud status is a limit of the node itself, so
 * its cause is that limit, also where a call fails too. "Failing" is a quiet status with errors, so
 * its cause is where the errors come from.
 */
export const findNodeCause = ({
  state,
  edges,
  shedAbove,
  mainErrorSource,
}: NodeCauseInput): NodeCause | undefined => {
  if (isFailingBehindItsStatus(state)) {
    return mainErrorSource && { kind: "errors", source: mainErrorSource };
  }

  if (state.status === "queueing") {
    const waitedOn = edges.find((edge) => edge.id === state.waitedOnEdgeId)?.to.nodeId;
    return waitedOn === undefined ? undefined : { kind: "waits-on", nodeId: waitedOn };
  }

  const isRefusing = state.status === "shedding" || state.status === "saturated";
  return isRefusing && isOneShardFull(state, shedAbove) ? { kind: "hot-shard" } : undefined;
};
