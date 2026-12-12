// The designs of the sweep that did not settle before item 32 landed, and what each one needs.
// Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/model-trust/shared-store-step.ts
//
// Each design is one edit of `checkout.fan-out`. In the starter, `orders` and `history` call the
// ledger, and `orders` calls `records` too. `MODEL.md` §8 item 32.
//
// Part 1 changes one more part of each design. Each line gives how many levels do not settle,
// then the outcome and the rounds of each level: `s` settled, `o` oscillating, `u` unfinished.
// Since the last pass of item 32 landed, each design settles as it is. A level with more than 64
// rounds took a pass more: 78 rounds is the last pass, and 142 to 145 is the pass with the floors
// of item 30 and then the last pass. One level of the ledger at 16 stays `unfinished`.
// Part 2 takes the edge at 4 replicas at 22×, with no retry and no scaler on the mailer. It
// walks rounds with no damping. For each round it gives the load of `records`, the rate where
// the search of `orders` closes, and the ceiling that the round gives `orders` after the pass
// that shares the ledger.
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { serveIteration } from "kzkt/simulation/solver/ceiling";
import {
  buildDesignIndex,
  getEntryRates,
  toRequestClassIds,
} from "kzkt/simulation/solver/design-index";
import { advanceIteration } from "kzkt/simulation/solver/graph";
import { solve } from "kzkt/simulation/solver/solve";
import { toWriteRequestClassIds } from "kzkt/simulation/workload";

import type { Design } from "kzkt/design/design";
import type { RequestClassRates } from "kzkt/simulation/solver/by-request-class";

type Change = (design: Design) => Design;

const components = buildComponentRegistry();
const scenario = buildScenarioRegistry().get("checkout.fan-out");
if (!scenario) throw new Error("the corpus no longer carries checkout.fan-out");
const starter = buildScenarioStarterDesign(scenario);

const withReplicas =
  (nodeId: string, replicas: number): Change =>
  (design) => ({
    ...design,
    nodes: design.nodes.map((node) => (node.id === nodeId ? { ...node, replicas } : node)),
  });
const withNoScaler =
  (nodeId: string): Change =>
  (design) => ({
    ...design,
    nodes: design.nodes.map((node) => {
      if (node.id !== nodeId) return node;
      const { autoscale: _removed, ...fixed } = node;
      return fixed;
    }),
  });
const withNoEdge =
  (edgeId: string): Change =>
  (design) => ({ ...design, edges: design.edges.filter((edge) => edge.id !== edgeId) });
const withNoRetry =
  (isEdge: (edgeId: string) => boolean): Change =>
  (design) => ({
    ...design,
    edges: design.edges.map((edge) => {
      if (!isEdge(edge.id)) return edge;
      const { retry: _removed, ...once } = edge;
      return once;
    }),
  });
const both =
  (first: Change, second: Change): Change =>
  (design) =>
    second(first(design));

const EDGE_LEVELS = Array.from({ length: 12 }, (_, index) => 21.25 + index * 0.25);
const DESIGNS: { name: string; edit: Change; levels: number[] }[] = [
  ...[4, 8, 16, 32].flatMap((replicas) => [
    {
      name: `The edge at ${String(replicas)}`,
      edit: withReplicas("edge", replicas),
      levels: EDGE_LEVELS,
    },
    {
      name: `The edge at ${String(replicas)}, no scaler`,
      edit: both(withNoScaler("edge"), withReplicas("edge", replicas)),
      levels: EDGE_LEVELS,
    },
  ]),
  { name: "Orders at 8", edit: withReplicas("orders", 8), levels: [4.5, 4.75, 5] },
  {
    name: "Orders at 8, no scaler",
    edit: both(withNoScaler("orders"), withReplicas("orders", 8)),
    levels: [4.5, 4.75, 5],
  },
  { name: "The ledger at 16", edit: withReplicas("ledger", 16), levels: [4, 4.25, 4.5] },
];
const CHANGES: { name: string; change: Change }[] = [
  { name: "as it is", change: (design) => design },
  { name: "history does not call the ledger", change: withNoEdge("history-ledger") },
  { name: "orders does not call the ledger", change: withNoEdge("orders-ledger") },
  { name: "records at 4 replicas", change: withReplicas("records", 4) },
  {
    name: "no retry on the calls to records",
    change: withNoRetry((edgeId) => edgeId === "orders-records"),
  },
  { name: "no retry on a call", change: withNoRetry(() => true) },
  {
    name: "the mailer with no scaler, at 8",
    change: both(withNoScaler("mailer"), withReplicas("mailer", 8)),
  },
];

console.log("1. What each design needs to stay with no steady state.\n");
DESIGNS.forEach(({ name, edit, levels }) => {
  CHANGES.forEach(({ name: changeName, change }) => {
    const design = change(edit(starter));
    const results = levels.map((trafficFactor) =>
      solve(
        { design, workload: scenario.workload, registryVersion: "probe", trafficFactor },
        { components },
      ),
    );
    const unsettled = results.filter(({ status: outcome }) => outcome !== "converged").length;
    console.log(
      `   ${name.padEnd(26)} ${changeName.padEnd(33)} ${String(unsettled).padStart(2)} of ${String(levels.length).padEnd(2)}  ${results.map(({ status: outcome, iterations }) => `${outcome.charAt(0)}${String(iterations)}`).join(" ")}`,
    );
  });
  console.log("");
});

const total = (rates: RequestClassRates | undefined): number =>
  [...(rates?.values() ?? [])].reduce((sum, rate) => sum + rate, 0);

const plain = both(
  both(
    withReplicas("edge", 4),
    withNoRetry(() => true),
  ),
  both(withNoScaler("mailer"), withReplicas("mailer", 8)),
)(starter);
const input = {
  design: plain,
  workload: scenario.workload,
  registryVersion: "probe",
  trafficFactor: 22,
};
const index = buildDesignIndex(plain, components, toWriteRequestClassIds(scenario.workload));
const entries = getEntryRates(input, index);
const segmentIds = toRequestClassIds(input);
const calm = new Map<string, RequestClassRates>(
  [...index.nodes.keys()].map((nodeId) => [nodeId, new Map(entries.get(nodeId) ?? [])]),
);

console.log("2. The edge at 4, with no retry and no scaler on the mailer, at 22×.\n");
console.log("   round  load of records  the search closes at  ceiling of orders");
Array.from({ length: 8 }).reduce<{
  offered: Map<string, RequestClassRates>;
  roots: Parameters<typeof serveIteration>[5];
}>(
  ({ offered, roots }, _, round) => {
    const served = serveIteration(index, offered, entries, segmentIds, undefined, roots);
    const next = advanceIteration(offered, index, entries, segmentIds, undefined, roots);
    console.log(
      `   ${String(round + 1).padStart(5)}  ${total(offered.get("records")).toFixed(0).padStart(15)}  ${(served.ceilingSearchRoots.get("orders")?.rps.toFixed(0) ?? "none").padStart(20)}  ${(served.ceilings.get("orders")?.toFixed(0) ?? "none").padStart(17)}`,
    );
    return { offered: next.offered, roots: next.ceilingSearchRoots };
  },
  { offered: calm, roots: undefined },
);
