import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { eventSimulationComponents, isRareCall, regimeEntries, toNode } from "./regimes";

import type { CallSpec, Regime, ServiceSpec } from "./regimes";
import type { Design, Edge } from "kzkt/design/design";
import type { NodeState } from "kzkt/simulation/output";

/** How the design states a call that only a share of the requests makes. */
export type RareCallForm = "fanout" | "share";

const forDefaultSegment = <Value>(value: Value): { bySegment: { default: Value } } => ({
  bySegment: { default: value },
});

const toEdge = (service: ServiceSpec, call: CallSpec, rareCallForm: RareCallForm): Edge => {
  const isStatedAsShare = isRareCall(call) && rareCallForm === "share";
  const isStatedAsFanout = isRareCall(call) && rareCallForm === "fanout";
  return {
    id: `${service.id}->${call.target}`,
    from: { node: service.id },
    to: { node: call.target },
    mode: "sync",
    fanout: forDefaultSegment(isStatedAsFanout ? call.probability * call.count : call.count),
    ...(isStatedAsShare ? { share: forDefaultSegment(call.probability) } : {}),
    ...(call.timeoutMs === undefined ? {} : { timeoutMs: forDefaultSegment(call.timeoutMs) }),
    ...(call.attempts === undefined
      ? {}
      : {
          retry: forDefaultSegment({
            attempts: call.attempts,
            ...(call.retryBudgetShare === undefined ? {} : { budget: call.retryBudgetShare }),
          }),
        }),
  };
};

const toDesign = (regime: Regime, rareCallForm: RareCallForm): Design => ({
  schema: "sdc/design@1",
  title: regime.name,
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    ...regime.services.map(toNode),
  ],
  edges: [
    ...regimeEntries(regime).map(([entryId, share]): Edge => ({
      id: `client->${entryId}`,
      from: { node: "client" },
      to: { node: entryId },
      mode: "sync",
      fanout: forDefaultSegment(1),
      ...(regime.entryShares === undefined ? {} : { share: forDefaultSegment(share) }),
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
