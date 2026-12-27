import type { LoadStatus, NodeStatus } from "kzkt/primitives";

/**
 * A healthy system carries a baseline — the registry gives every component a
 * `baseErrorRate` — so a surface that reacts to any nonzero figure glows
 * forever, which is the nagging ADR-033 rules out. One in a hundred
 * requests failing is where a user should look up.
 */
export const FAILING_ERROR_SHARE = 0.01;

/** Whether a node or a call is worth flagging as failing. */
export const isFailing = (state: { errorRate: number }): boolean =>
  state.errorRate >= FAILING_ERROR_SHARE;

/**
 * The node statuses, the worst first. A node shows the first one that holds for it, so `failing`
 * shows only where its own load says nothing is wrong.
 */
export const NODE_STATUS_ORDER: readonly NodeStatus[] = [
  "down",
  "unconverged",
  "retry-storm",
  "saturated",
  "shedding",
  "limited",
  "queueing",
  "failing",
  "idle",
  "healthy",
];

/** The statuses that say nothing is wrong at a node. */
export const QUIET_STATUSES: readonly NodeStatus[] = ["idle", "healthy"];

export interface NodeStatusFacts {
  loadStatus: LoadStatus;
  errorRate: number;
  /** On a cycle whose load has no end value. */
  isUnconverged: boolean;
}

export const toNodeStatus = ({
  loadStatus,
  errorRate,
  isUnconverged,
}: NodeStatusFacts): NodeStatus => {
  const holding: readonly NodeStatus[] = [
    loadStatus,
    ...(isUnconverged ? (["unconverged"] as const) : []),
    ...(isFailing({ errorRate }) ? (["failing"] as const) : []),
  ];
  return NODE_STATUS_ORDER.find((status) => holding.includes(status)) ?? loadStatus;
};

/** Whether `to` is a worse status than `from`. Between the two quiet statuses, neither is worse. */
export const isWorseStatus = (from: NodeStatus, to: NodeStatus): boolean =>
  !QUIET_STATUSES.includes(to) && NODE_STATUS_ORDER.indexOf(to) < NODE_STATUS_ORDER.indexOf(from);
