// A design that does not settle while one of its nodes has a scaler, although no fleet moves.
// Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/model-trust/pool-on-a-scaler.ts
//
// The design is `checkout.fan-out` with `orders` at 16 replicas, which is one edit of the starter.
// Each row is that design with some of its three scalers removed. A node with no scaler keeps the
// replicas that the row names. The columns give the traffic levels where the solve does not
// settle, and the status of `orders` at each of them. `MODEL.md` §8 item 31.
import { createScenarioSeedDesign } from "kzkt/design/new-design";
import { loadComponentRegistry, loadScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver/solve";

import type { Design } from "kzkt/design/design";

const TRAFFIC_LEVELS = [
  0.5, 1, 2, 3, 4, 4.25, 4.5, 5, 5.5, 6, 6.25, 6.5, 6.75, 7, 7.25, 7.5, 8, 10, 12, 16,
];

const components = loadComponentRegistry();
const scenario = loadScenarioRegistry().get("checkout.fan-out");
if (!scenario) throw new Error("the corpus no longer carries checkout.fan-out");
const starter = createScenarioSeedDesign(scenario);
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
    return result.outcome === "settled"
      ? []
      : [
          `${String(trafficFactor)}× ${result.outcome}, ${String(result.iterations)} rounds, orders ${orders?.status ?? "?"} on ${String(orders?.replicas)}`,
        ];
  });
  console.log(`${name}: ${String(unsettled.length)} of ${String(TRAFFIC_LEVELS.length)} levels`);
  unsettled.forEach((line) => console.log(`   ${line}`));
};

console.log("The traffic levels where the solve does not settle.\n");
report("The starter, with orders at 4 replicas", starter);
report("Orders at 16, each scaler as declared", edited);
report("Orders with no scaler, at 16", withFixedFleets({ orders: 16 }));
report("The edge with no scaler, at 2", withFixedFleets({ edge: 2 }));
report("The mailer with no scaler, at 8", withFixedFleets({ mailer: 8 }));
report(
  "No scaler: edge 2, orders 16, mailer 8",
  withFixedFleets({ edge: 2, orders: 16, mailer: 8 }),
);
