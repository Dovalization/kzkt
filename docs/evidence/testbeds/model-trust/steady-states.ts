// Does the load map of the solver have a second steady state? The solve starts each node at its
// entry rate, which is the least state, and reports where the iteration settles. This probe also
// starts from a retry storm and reports where THAT settles. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/model-trust/steady-states.ts
//
// `scope-model-trust.md` holds the results. `MODEL.md` §4 says that nothing rules out a second
// fixed point. This probe finds one. `event-simulation.ts` shows the same design in a simulation
// with a clock: after a stall of 2 seconds, it does not recover.
import { readFileSync } from "node:fs";

import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import {
  buildDesignIndex,
  getEntryRates,
  toRequestClassIds,
} from "kzkt/simulation/solver/design-index";
import { advanceIteration } from "kzkt/simulation/solver/graph";
import { buildDefaultWorkload, toWriteRequestClassIds } from "kzkt/simulation/workload";

import type { Design } from "kzkt/design/design";
import type { SolveInput } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

const components = buildComponentRegistry();
const STORM_FACTOR = 20;
const MOST_ROUNDS = 600;
/** The size of a step, by round. A shorter step has the same fixed points, and settles a design that swings. */
const stepAt = (round: number): number =>
  round < 50 ? 1 : round < 200 ? 0.5 : round < 400 ? 0.25 : 0.125;
/** The relative change at which the solve itself stops (`graph.ts`). */
const SETTLED_WITHIN = 1e-4;
const RUNGS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16];

interface Settled {
  /** The load that each node is offered, summed over the request types. */
  offered: ReadonlyMap<string, number>;
  /** The same, at half of the rounds. It shows which way a slow iteration still moves. */
  halfway: ReadonlyMap<string, number>;
  hasSettled: boolean;
}

const total = (rates: ReadonlyMap<string, number> | undefined): number =>
  [...(rates?.values() ?? [])].reduce((sum, rate) => sum + rate, 0);

/** The iteration of the solve, with no damping, from the entry rates or from a storm. */
const settleFrom = (input: SolveInput, start: "calm" | "storm"): Settled => {
  const index = buildDesignIndex(input.design, components, toWriteRequestClassIds(input.workload));
  const entries = getEntryRates(input, index);
  const segmentIds = toRequestClassIds(input);
  const nodeIds = [...index.nodes.keys()];
  const entryTotal = [...entries.values()].reduce((sum, rates) => sum + total(rates), 0);

  const first = new Map(
    nodeIds.map((nodeId): [string, Map<string, number>] => [
      nodeId,
      start === "calm"
        ? new Map(entries.get(nodeId) ?? [])
        : new Map(segmentIds.map((segmentId) => [segmentId, entryTotal * STORM_FACTOR])),
    ]),
  );

  const state: {
    offered: Map<string, Map<string, number>>;
    seeds: Parameters<typeof advanceIteration>[4];
    hasSettled: boolean;
  } = {
    offered: first,
    seeds: undefined,
    hasSettled: false,
  };
  const totals = (): Map<string, number> =>
    new Map(nodeIds.map((nodeId) => [nodeId, total(state.offered.get(nodeId))]));
  const halfway = { offered: totals() };
  for (let round = 0; round < MOST_ROUNDS && !state.hasSettled; round += 1) {
    const { offered: next, facts } = advanceIteration(
      state.offered,
      index,
      entries,
      segmentIds,
      state.seeds,
    );
    state.hasSettled = nodeIds.every((nodeId) => {
      const before = total(state.offered.get(nodeId));
      const after = total(next.get(nodeId));
      return Math.abs(after - before) <= SETTLED_WITHIN * Math.max(1, after);
    });
    const previous = state.offered;
    const step = stepAt(round);
    state.offered =
      step === 1
        ? next
        : new Map(
            nodeIds.map((nodeId): [string, Map<string, number>] => [
              nodeId,
              new Map(
                segmentIds.map((segmentId) => [
                  segmentId,
                  (1 - step) * (previous.get(nodeId)?.get(segmentId) ?? 0) +
                    step * (next.get(nodeId)?.get(segmentId) ?? 0),
                ]),
              ),
            ]),
          );
    state.seeds = facts.cycleSeeds;
    if (round < MOST_ROUNDS / 2) halfway.offered = totals();
  }

  return {
    offered: totals(),
    halfway: halfway.offered,
    hasSettled: state.hasSettled,
  };
};

/** The node whose load differs most between the two starts, when one differs by more than 1%. */
const widestGap = (calm: Settled, storm: Settled): { nodeId: string; ratio: number } | undefined =>
  [...calm.offered]
    .map(([nodeId, calmRate]) => ({
      nodeId,
      ratio: (storm.offered.get(nodeId) ?? 0) / Math.max(calmRate, 1e-9),
    }))
    .filter(({ ratio }) => ratio > 1.01)
    .sort((left, right) => right.ratio - left.ratio)[0];

// ── Part 1: one small design ────────────────────────────────────────────────────────────────

const small = (retryBudget: number | undefined): Design => ({
  title: "api and db",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 4 },
    { id: "db", componentId: "sql-store", replicas: 1 },
  ],
  edges: [
    {
      id: "e1",
      from: { nodeId: "client" },
      to: { nodeId: "api" },
      mode: "sync",
      fanout: { byRequestClass: { default: 1 } },
    },
    {
      id: "e2",
      from: { nodeId: "api" },
      to: { nodeId: "db" },
      mode: "sync",
      fanout: { byRequestClass: { default: 1 } },
      timeoutMs: { byRequestClass: { default: 40 } },
      retry: {
        byRequestClass: {
          default: { attempts: 3, ...(retryBudget === undefined ? {} : { budget: retryBudget }) },
        },
      },
    },
  ],
});

console.log("1. api (4 replicas) -> db (1 replica, 4,000 rps). 3 attempts, 40 ms timeout.");
console.log("   What the db is offered, by where the iteration starts.\n");
console.log("   entry rps   no budget: calm     storm          budget 0.1: calm     storm");
[1000, 1200, 1300, 1400, 2000, 3000, 3400, 3600].forEach((rps) => {
  const cells = [undefined, 0.1].map((retryBudget) => {
    const input: SolveInput = {
      design: small(retryBudget),
      workload: { ...buildDefaultWorkload("client"), rps },
      registryVersion: "probe",
    };
    const calm = settleFrom(input, "calm").offered.get("db") ?? 0;
    const storm = settleFrom(input, "storm").offered.get("db") ?? 0;
    const isTwo = storm > calm * 1.01;
    return `${calm.toFixed(0).padStart(12)} ${storm.toFixed(0).padStart(9)}${isTwo ? "  TWO" : "     "}`;
  });
  console.log(`   ${String(rps).padStart(9)}   ${cells.join("        ")}`);
});

// ── Part 2: each design that the product ships ──────────────────────────────────────────────

interface Shipped {
  name: string;
  design: Design;
  workload: WorkloadInput;
}

const auditDesign = (file: string): Shipped => {
  const document = parseDesignText(
    readFileSync(`docs/evidence/testbeds/product-audit/${file}.design.yaml`, "utf8"),
  ).document;
  const workload = toWorkload(document);
  if (!workload) throw new Error(`${file} declares no workload`);
  return { name: `audit: ${file}`, design: fromDesignDocument(document), workload };
};

const shipped: Shipped[] = [
  ...[...buildScenarioRegistry().values()].map((scenario) => ({
    name: `scenario: ${scenario.id}`,
    design: buildScenarioStarterDesign(scenario),
    workload: scenario.workload,
  })),
  ...["checkout-sync", "checkout-queued", "home-feed-fan-out-on-read", "filler"].map(auditDesign),
];

console.log("\n2. Each shipped design, at each rung of the traffic ladder.");
console.log("   A rung is listed when the storm start settles above the calm start.\n");
shipped.forEach(({ name, design, workload }) => {
  const retrying = design.edges.filter((edge) => edge.retry !== undefined).length;
  const found = RUNGS.flatMap((trafficFactor) => {
    const input: SolveInput = { design, workload, registryVersion: "probe", trafficFactor };
    const calm = settleFrom(input, "calm");
    const storm = settleFrom(input, "storm");
    const gap = widestGap(calm, storm);
    if (!gap) return [];
    const label = design.nodes.find((node) => node.id === gap.nodeId)?.label ?? gap.nodeId;
    if (calm.hasSettled && storm.hasSettled)
      return [`${String(trafficFactor)}x: ${label} gets ${gap.ratio.toFixed(2)} times the load`];

    // A loop near its limit moves a little each round. The two starts then close on one state.
    const fromCalm = calm.offered.get(gap.nodeId) ?? 0;
    const fromStorm = storm.offered.get(gap.nodeId) ?? 0;
    const gapAtHalf = (storm.halfway.get(gap.nodeId) ?? 0) - (calm.halfway.get(gap.nodeId) ?? 0);
    const isClosing = fromStorm - fromCalm < gapAtHalf;
    return [
      `${String(trafficFactor)}x: after ${String(MOST_ROUNDS)} rounds, ${label} is at ${fromCalm.toFixed(0)} rps from calm and at ${fromStorm.toFixed(0)} rps from the storm. ${isClosing ? "The two still close on one state." : "The two do not close."}`,
    ];
  });
  console.log(
    `   ${name.padEnd(36)} ${String(design.nodes.length).padStart(2)} nodes, ${String(retrying)} edges that retry: ${found.length === 0 ? "one steady state at each rung" : ""}`,
  );
  found.forEach((line) => console.log(`       ${line}`));
});
