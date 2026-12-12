import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { eventSimulationComponents, isRareCall, regimeEntries, toNode } from "./regimes";

import type { CallSpec, Regime, ServiceSpec } from "./regimes";
import type { Design, Edge } from "kzkt/design/design";
import type { NodeState } from "kzkt/simulation/output";

/** How the design states a call that only a share of the requests makes. */
export type RareCallForm = "fanout" | "share";

const forDefaultRequestClass = <Value>(value: Value): { byRequestClass: { default: Value } } => ({
  byRequestClass: { default: value },
});

const toEdge = (service: ServiceSpec, call: CallSpec, rareCallForm: RareCallForm): Edge => {
  const isStatedAsShare = isRareCall(call) && rareCallForm === "share";
  const isStatedAsFanout = isRareCall(call) && rareCallForm === "fanout";
  return {
    id: `${service.id}->${call.target}`,
    from: { nodeId: service.id },
    to: { nodeId: call.target },
    mode: "sync",
    fanout: forDefaultRequestClass(isStatedAsFanout ? call.probability * call.count : call.count),
    ...(isStatedAsShare ? { trafficShare: forDefaultRequestClass(call.probability) } : {}),
    ...(call.timeoutMs === undefined ? {} : { timeoutMs: forDefaultRequestClass(call.timeoutMs) }),
    ...(call.attempts === undefined
      ? {}
      : {
          retry: forDefaultRequestClass({
            attempts: call.attempts,
            ...(call.retryBudgetShare === undefined ? {} : { budget: call.retryBudgetShare }),
          }),
        }),
  };
};

const toDesign = (regime: Regime, rareCallForm: RareCallForm): Design => ({
  title: regime.name,
  nodes: [{ id: "client", componentId: "client", replicas: 1 }, ...regime.services.map(toNode)],
  edges: [
    ...regimeEntries(regime).map(([entryId, share]): Edge => ({
      id: `client->${entryId}`,
      from: { nodeId: "client" },
      to: { nodeId: entryId },
      mode: "sync",
      fanout: forDefaultRequestClass(1),
      ...(regime.entryShares === undefined ? {} : { trafficShare: forDefaultRequestClass(share) }),
    })),
    ...regime.services.flatMap((service) =>
      service.calls.map((call) => toEdge(service, call, rareCallForm)),
    ),
  ],
});

/** The answer of the board for the same design at the same rate, by node id. */
export const solveOnBoard = (
  regime: Regime,
  rareCallForm: RareCallForm,
): Readonly<Record<string, NodeState>> =>
  solve(
    {
      design: toDesign(regime, rareCallForm),
      workload: { ...buildDefaultWorkload("client"), rps: regime.rps },
      registryVersion: "event-simulation",
    },
    { components: eventSimulationComponents },
  ).nodes;
