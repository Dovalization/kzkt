// A pool that served more than its threads let through, and the solve that did not settle
// because of it. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/model-trust/pool-on-a-scaler.ts
//
// The design is `checkout.fan-out` with `orders` at 16 replicas, which is one edit of the starter.
// `MODEL.md` §8 item 31. A shortcut of the ceiling search was the cause. It went on 2026-12-08, so
// each level of part 1 now settles, and no line of part 2 is above the rate of its threads.
//
// Part 1 gives that design with some of its three scalers removed. A node with no scaler keeps
// the replicas that the row names. The lines give the traffic levels where the solve does not
// settle, and the status of `orders` at each of them.
// Part 2 gives `orders` with no scaler, where each solve settles. It reads the mean hold of
// `orders` from the settled round, and it gives the rate that the threads let through at that
// hold. Where the solver serves more than that rate, the answer breaks the pool limit.
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import {
  buildDesignIndex,
  getEntryRates,
  toRequestClassIds,
} from "kzkt/simulation/solver/design-index";
import { propagate } from "kzkt/simulation/solver/graph";
import { getScaledReplicas } from "kzkt/simulation/solver/node";
import { solve } from "kzkt/simulation/solver/solve";
import { listEffectiveHoldingTimeMeanMs } from "kzkt/simulation/solver/iteration-facts";
import { toWriteRequestClassIds } from "kzkt/simulation/workload";

import type { Design } from "kzkt/design/design";

const TRAFFIC_LEVELS = [
  0.5, 1, 2, 3, 4, 4.25, 4.5, 5, 5.5, 6, 6.25, 6.5, 6.75, 7, 7.25, 7.5, 8, 10, 12, 16,
];

const components = buildComponentRegistry();
const scenario = buildScenarioRegistry().get("checkout.fan-out");
if (!scenario) throw new Error("the corpus no longer carries checkout.fan-out");
const starter = buildScenarioStarterDesign(scenario);
const edited: Design = {
  ...starter,
  nodes: starter.nodes.map((node) => (node.id === "orders" ? { ...node, replicas: 16 } : node)),
};

/** `edited` with no scaler on each node of `fixedReplicas`, at the replicas it names. */
const withFixedFleets = (fixedReplicas: Readonly<Record<string, number>>): Design => ({
  ...edited,
  nodes: edited.nodes.map((node) => {
    const replicas = fixedReplicas[node.id];
    if (replicas === undefined) return node;
    const { autoscale: _removed, ...fixed } = node;
    return { ...fixed, replicas };
  }),
});

const report = (name: string, design: Design): void => {
  const unsettled = TRAFFIC_LEVELS.flatMap((trafficFactor) => {
    const result = solve(
      { design, workload: scenario.workload, registryVersion: "probe", trafficFactor },
      { components },
    );
    const orders = result.nodes.orders;
    return result.status === "converged"
      ? []
      : [
          `${String(trafficFactor)}× ${result.status}, ${String(result.iterations)} rounds, orders ${orders?.status ?? "?"} on ${String(orders?.replicas)}`,
        ];
  });
  console.log(`${name}: ${String(unsettled.length)} of ${String(TRAFFIC_LEVELS.length)} levels`);
  unsettled.forEach((line) => console.log(`   ${line}`));
};

console.log("1. The traffic levels where the solve does not settle.\n");
report("The starter, with orders at 4 replicas", starter);
report("Orders at 16, each scaler as declared", edited);
report("Orders with no scaler, at 16", withFixedFleets({ orders: 16 }));
report("The edge with no scaler, at 2", withFixedFleets({ edge: 2 }));
report("The mailer with no scaler, at 8", withFixedFleets({ mailer: 8 }));
report(
  "No scaler: edge 2, orders 16, mailer 8",
  withFixedFleets({ edge: 2, orders: 16, mailer: 8 }),
);

const fixedOrders = withFixedFleets({ orders: 16 });
const index = buildDesignIndex(fixedOrders, components, toWriteRequestClassIds(scenario.workload));
const orders = index.nodes.get("orders");
if (!orders) throw new Error("the starter no longer carries orders");

console.log(
  "\n2. Orders with no scaler, at 16: what it serves and what its threads let through.\n",
);
console.log("   level  outcome   served   hold ms  threads  threads let through");
TRAFFIC_LEVELS.filter((trafficFactor) => trafficFactor >= 5.5 && trafficFactor <= 10).forEach(
  (trafficFactor) => {
    const input = {
      design: fixedOrders,
      workload: scenario.workload,
      registryVersion: "probe",
      trafficFactor,
    };
    const flow = propagate(index, getEntryRates(input, index), toRequestClassIds(input));
    const servedRps = [...(flow.served.get("orders")?.values() ?? [])].reduce(
      (sum, rate) => sum + rate,
      0,
    );
    const offeredRps = [...(flow.offered.get("orders")?.values() ?? [])].reduce(
      (sum, rate) => sum + rate,
      0,
    );
    const [holdMs = 0] = listEffectiveHoldingTimeMeanMs(
      index,
      { offered: flow.offered, served: flow.served, ceilings: flow.ceilings, previous: undefined },
      ["orders"],
    );
    const threads =
      orders.resolved.concurrency * getScaledReplicas(orders.node, orders.resolved, offeredRps);
    const letThrough = (threads * 1000) / holdMs;
    console.log(
      `   ${`${String(trafficFactor)}×`.padStart(5)}  ${flow.status.padEnd(8)} ${servedRps.toFixed(0).padStart(7)}  ${holdMs.toFixed(1).padStart(8)}  ${String(threads).padStart(7)}  ${letThrough.toFixed(0).padStart(8)}${servedRps > letThrough * 1.001 ? "  more than the pool lets through" : ""}`,
    );
  },
);
