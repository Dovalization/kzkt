// Where would a ceiling from the thread pool bind, and by how much? The solver already counts the
// requests that a node holds, and compares the count with `concurrency × replicas`. Today the
// result is a status only. This probe reads the same count from the unchanged solver, and runs
// the event simulation beside three closed forms. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/census.ts
//
// Part 1: each component of the registry. Part 2: each shipped design at each rung. Part 3: a
// full thread pool behind a slow call. Part 4: a caller in front of a store at its rate. Part 5:
// one component above its rate. `docs/roadmaps/56-components-behave-like-the-product-they-name.md`
// holds the results.
import { readFileSync } from "node:fs";

import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import {
  buildDesignIndex,
  getCapacityAt,
  getChargedRpsAt,
  getEntryRates,
  getQueuedServiceRatioAt,
  toRequestClassIds,
} from "kzkt/simulation/solver/design-index";
import { propagate } from "kzkt/simulation/solver/graph";
import { toMean } from "kzkt/simulation/solver/lognormal";
import { getScaledReplicas } from "kzkt/simulation/solver/node";
import { toWriteRequestClassIds } from "kzkt/simulation/workload";

import { solveOnBoard } from "../../../../tests/event-simulation/board";
import {
  eventSimulationComponents,
  REGIMES,
  toNode,
} from "../../../../tests/event-simulation/regimes";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";
import type { Design } from "kzkt/design/design";
import type { SolveInput } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

const components = buildComponentRegistry();
const RUNGS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16];

const total = (rates: ReadonlyMap<string, number> | undefined): number =>
  [...(rates?.values() ?? [])].reduce((sum, rate) => sum + rate, 0);

const pad = (value: string | number, width: number): string => String(value).padStart(width);

// ── Part 1: each component ──────────────────────────────────────────────────────────────────

console.log("1. Each component that states a rate and a concurrency, for one replica.");
console.log("   'in service' is the count of requests in its own work at the full rate.");
console.log("   'fills at' is the mean time that a request can hold a thread before the threads");
console.log("   are full at the full rate. 'room' is that time over the mean of its own work.\n");
console.log(
  "   component               rate   mean work  concurrency  in service   fills at    room",
);
[...components.values()]
  .flatMap((component) => {
    const { replicaCapacityRps, serviceTimeMs, concurrency } = component.baseline ?? {};
    if (!replicaCapacityRps || !concurrency || !serviceTimeMs) return [];
    const meanWorkMs = toMean(serviceTimeMs.p50 ?? 0, serviceTimeMs.p99 ?? 0);
    const fillsAtMs = (concurrency / replicaCapacityRps) * 1000;
    return [{ id: component.id, replicaCapacityRps, meanWorkMs, concurrency, fillsAtMs }];
  })
  .sort((left, right) => left.fillsAtMs / left.meanWorkMs - right.fillsAtMs / right.meanWorkMs)
  .forEach(({ id, replicaCapacityRps, meanWorkMs, concurrency, fillsAtMs }) => {
    const inService = (replicaCapacityRps * meanWorkMs) / 1000;
    console.log(
      `   ${id.padEnd(20)} ${pad(replicaCapacityRps, 7)} ${pad(meanWorkMs.toPrecision(3), 8)} ms ${pad(concurrency, 11)} ${pad(inService.toFixed(0), 11)} ${pad(fillsAtMs.toPrecision(3), 7)} ms ${pad((fillsAtMs / meanWorkMs).toFixed(1), 6)}x`,
    );
  });

// ── Part 2: each shipped design, at each rung ───────────────────────────────────────────────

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

interface Held {
  label: string;
  componentId: string;
  /** The requests that the node holds in its threads, over `concurrency × replicas`. */
  ratio: number;
  /** The same ratio when the wait in the queue in front of the node also counts, as the status counts it today. */
  ratioWithBacklog: number;
  offeredRps: number;
  servedRps: number;
  /** The mean time that a request holds a thread, in ms. The wait in the queue in front of the node is not in it. */
  holdMs: number;
}

/** Each node of a solved design that has threads, with the count that it holds over its limit. */
const heldByNode = (input: SolveInput): Held[] => {
  const index = buildDesignIndex(input.design, components, toWriteRequestClassIds(input.workload));
  const flow = propagate(index, getEntryRates(input, index), toRequestClassIds(input));

  return [...index.nodes].flatMap(([nodeId, entry]) => {
    const { concurrency, replicaCapacityRps, isRateFromConcurrency } = entry.resolved;
    if (concurrency <= 0 || replicaCapacityRps <= 0 || isRateFromConcurrency) return [];

    const offered = flow.offered.get(nodeId) ?? new Map<string, number>();
    const offeredRps = total(offered);
    const served = flow.served.get(nodeId) ?? new Map<string, number>();
    const servedRps = total(served);
    const replicas = getScaledReplicas(entry.node, entry.resolved, offeredRps);

    // The wait in the queue in front of the node, as `walk.ts` computes it: a full queue that
    // drains at the rate of its machine. A request in that queue holds no thread.
    const running = getCapacityAt(entry, offeredRps);
    const isQueueFull =
      getChargedRpsAt(entry, offered, index.writeRequestClassIds, offeredRps) >=
      running.effectiveRps;
    const queuedRatio = getQueuedServiceRatioAt(
      entry,
      served,
      index.writeRequestClassIds,
      offeredRps,
    );
    const backlogMs =
      isQueueFull && Number.isFinite(entry.resolved.queueCapacity) && running.nominalRps > 0
        ? ((entry.resolved.queueCapacity * replicas * queuedRatio) / running.nominalRps) * 1000
        : 0;

    const heldWith = (waitInBacklogMs: number): number =>
      [...served].reduce(
        (sum, [segmentId, rate]) =>
          sum +
          (rate *
            toMean(
              (flow.latencyP50ByNodeRequestClass.get(nodeId)?.get(segmentId) ?? 0) -
                waitInBacklogMs,
              (flow.latencyByNodeRequestClass.get(nodeId)?.get(segmentId) ?? 0) - waitInBacklogMs,
            )) /
            1000,
        0,
      );
    const inThreads = heldWith(backlogMs);
    const limit = concurrency * replicas;
    return [
      {
        label: entry.node.label ?? entry.node.componentId,
        componentId: entry.node.componentId,
        ratio: limit > 0 ? inThreads / limit : 0,
        ratioWithBacklog: limit > 0 ? heldWith(0) / limit : 0,
        offeredRps,
        servedRps,
        holdMs: servedRps > 0 ? (inThreads / servedRps) * 1000 : 0,
      },
    ];
  });
};

console.log("\n2. Each shipped design, at each rung of the traffic ladder.");
console.log(
  "   A node is listed when it holds more requests in its threads than it has threads. The",
);
console.log("   ceiling would bind there. 'x1.8' means that the node holds 1.8 times its threads.");
console.log("   The wait in the queue in front of a node is not in the count.\n");
const census = {
  nodeRungs: 0,
  above: 0,
  aboveAndServesAll: 0,
  aboveOnlyWithBacklog: 0,
  designs: 0,
  atOne: 0,
  firstRung: new Map<string, number>(),
};
shipped.forEach(({ name, design, workload }) => {
  const lines = RUNGS.flatMap((trafficFactor) => {
    const held = heldByNode({ design, workload, registryVersion: "probe", trafficFactor });
    census.nodeRungs += held.length;
    const above = held.filter(({ ratio }) => ratio > 1);
    census.above += above.length;
    census.aboveOnlyWithBacklog += held.filter(
      ({ ratio, ratioWithBacklog }) => ratio <= 1 && ratioWithBacklog > 1,
    ).length;
    if (above.length > 0 && !census.firstRung.has(name)) census.firstRung.set(name, trafficFactor);
    census.aboveAndServesAll += above.filter(
      ({ offeredRps, servedRps }) => servedRps > offeredRps * 0.9999,
    ).length;
    if (trafficFactor === 1) census.atOne += above.length;
    return above.map(
      ({ label, componentId, ratio, offeredRps, servedRps, holdMs }) =>
        `${pad(trafficFactor, 4)}x  ${label.padEnd(22)} ${componentId.padEnd(20)} x${ratio.toFixed(2).padEnd(6)} serves ${pad(servedRps.toFixed(0), 6)} of ${pad(offeredRps.toFixed(0), 6)} rps, holds each for ${holdMs.toPrecision(3)} ms`,
    );
  });
  if (lines.length > 0) census.designs += 1;
  console.log(`   ${name}: ${lines.length === 0 ? "no node above its threads" : ""}`);
  lines.forEach((line) => console.log(`     ${line}`));
});
console.log(
  `\n   ${String(census.above)} of ${String(census.nodeRungs)} node-rungs are above their threads, in ${String(census.designs)} of ${String(shipped.length)} designs.`,
);
console.log(
  `   ${String(census.atOne)} of them are at 1x. ${String(census.aboveAndServesAll)} of them serve each request today.`,
);
console.log(
  `   ${String(census.aboveOnlyWithBacklog)} more node-rungs are above their threads only when the wait in the queue in front of the node counts.`,
);
console.log(
  `   The first rung with a node above its threads: ${[...census.firstRung].map(([name, rung]) => `${name.replace(/^(scenario|audit): /, "")} ${String(rung)}x`).join(", ")}.`,
);

// ── Part 3: the closed form beside the event simulation ─────────────────────────────────────

console.log(
  "\n3. The event simulation designs where a service holds more requests than its threads.",
);
console.log("   'ceiling' is the closed form: the threads over the mean hold, and a full queue in");
console.log("   front of the threads that drains at that rate.\n");
REGIMES.forEach((regime) => {
  const entryService = regime.services[0];
  if (!entryService) return;
  const state = solveOnBoard(regime, "share")[entryService.id];
  const capacity = eventSimulationComponents.get(toNode(entryService).componentId)?.baseline;
  if (!state || !capacity?.concurrency) return;
  const threads =
    (entryService.params?.["concurrency"] ?? capacity.concurrency) * entryService.replicas;
  const holdMs = toMean(state.latencyP50Ms, state.latencyP99Ms);
  const held = (state.throughputRps * holdMs) / 1000;
  if (held <= threads) return;

  const measured = simulate(regime, EVENT_SIMULATION_SEED).get(entryService.id);
  if (!measured) return;
  const ceilingRps = threads / (holdMs / 1000);
  const queueWaitMs = (((capacity.queueCapacity ?? 0) * entryService.replicas) / ceilingRps) * 1000;
  const errorRate = 1 - (ceilingRps / state.offeredRps) * (1 - state.errorRate);
  const rows: [string, number, number, number][] = [
    [
      "answered, rps",
      measured.answeredRps,
      state.offeredRps * (1 - state.errorRate),
      state.offeredRps * (1 - errorRate),
    ],
    ["errors, %", measured.errorRate * 100, state.errorRate * 100, errorRate * 100],
    ["p50, ms", measured.p50Ms, state.latencyP50Ms, state.latencyP50Ms + queueWaitMs],
    ["p99, ms", measured.p99Ms, state.latencyP99Ms, state.latencyP99Ms + queueWaitMs],
  ];
  console.log(
    `   ${regime.name}: ${entryService.id} holds ${held.toFixed(0)} requests on ${String(threads)} threads, each for ${holdMs.toFixed(0)} ms.`,
  );
  console.log("     figure         event simulation       board     ceiling");
  rows.forEach(([name, eventSimulation, board, ceiling]) => {
    console.log(
      `     ${name.padEnd(14)} ${pad(eventSimulation.toPrecision(4), 16)} ${pad(board.toPrecision(4), 11)} ${pad(ceiling.toPrecision(4), 11)}`,
    );
  });
});

// ── Part 4: a caller in front of a store that is offered too much ───────────────────────────

const CALLER = { id: "api", component: "app-server" };
const CALLEE = { id: "index", component: "search-index" };

/** One App Server calls one Search Index. Each has one replica, so each has one queue. */
const backPressure = (rps: number): Regime => ({
  name: `back-pressure-${String(rps)}`,
  subject: "limits",
  about: "api -> index, one replica each. No timeout and no retry.",
  services: [
    {
      ...CALLER,
      replicas: 1,
      calls: [{ target: CALLEE.id, probability: 1, count: 1 }],
      callOrder: "sequence",
    },
    { ...CALLEE, replicas: 1, calls: [], callOrder: "sequence" },
  ],
  rps,
  seconds: 60,
  warmUpSeconds: 20,
});

const callerCapacity = components.get(CALLER.component)?.baseline;
const calleeRps = components.get(CALLEE.component)?.baseline?.replicaCapacityRps ?? 0;
const callerPlaces = (callerCapacity?.queueCapacity ?? 0) + (callerCapacity?.concurrency ?? 0);

console.log("\n4. api (1 App Server, 128 threads) -> index (1 Search Index, 2,000 rps).");
console.log("   No timeout and no retry. Where the design refuses a request, and how long an");
console.log("   answer takes. 'closed form' holds the index at its rate: the threads of api are");
console.log("   full, so api answers at that rate, and a request is in api for its places");
console.log("   (queue and threads) over that rate.\n");
[1500, 1900, 2100, 2400, 2800].forEach((rps) => {
  const regime = backPressure(rps);
  const measured = simulate(regime, EVENT_SIMULATION_SEED);
  const board = solveOnBoard(regime, "share");
  const eventSimulationCaller = measured.get(CALLER.id);
  const eventSimulationCallee = measured.get(CALLEE.id);
  const boardCaller = board[CALLER.id];
  const boardCallee = board[CALLEE.id];
  if (!eventSimulationCaller || !eventSimulationCallee || !boardCaller || !boardCallee) return;

  const line = (
    source: string,
    answeredRps: number,
    errorRate: number,
    p50Ms: number,
    calleeOfferedRps: number,
    calleeErrorRate: number,
  ): string =>
    `${source.padEnd(16)} api answers ${pad(answeredRps.toFixed(0), 4)} rps, ${pad((errorRate * 100).toFixed(1), 4)}% errors, p50 ${pad(p50Ms.toFixed(0), 3)} ms. index is offered ${pad(calleeOfferedRps.toFixed(0), 4)} rps and refuses ${(calleeErrorRate * 100).toFixed(1)}%.`;

  console.log(
    `   ${pad(rps, 4)} rps  ${line("event simulation", eventSimulationCaller.answeredRps, eventSimulationCaller.errorRate, eventSimulationCaller.p50Ms, eventSimulationCallee.offeredRps, eventSimulationCallee.errorRate)}`,
  );
  console.log(
    `             ${line("board", boardCaller.offeredRps * (1 - boardCaller.errorRate), boardCaller.errorRate, boardCaller.latencyP50Ms, boardCallee.offeredRps, boardCallee.errorRate)}`,
  );
  if (rps > calleeRps)
    console.log(
      `             ${line("closed form", calleeRps, 1 - calleeRps / rps, (callerPlaces / calleeRps) * 1000, calleeRps, 0)}`,
    );
});

// ── Part 5: one component above its rate ────────────────────────────────────────────────────

console.log("\n5. One component with one replica, offered 120% of its rate. No calls.");
console.log("   'places' is the closed form: the queue and the threads, over the rate.\n");
console.log(
  "   component             offered   event simulation: answers     p50     board: answers     p50     places: p50",
);
["app-server", "sql-store", "search-index", "nosql-store"].forEach((componentId) => {
  const capacity = components.get(componentId)?.baseline;
  if (!capacity?.replicaCapacityRps) return;
  const rps = capacity.replicaCapacityRps * 1.2;
  const regime: Regime = {
    name: `over-rate-${componentId}`,
    subject: "limits",
    about: "One component above its rate.",
    services: [
      { id: "only", component: componentId, replicas: 1, calls: [], callOrder: "sequence" },
    ],
    rps,
    seconds: 60,
    warmUpSeconds: 20,
  };
  const measured = simulate(regime, EVENT_SIMULATION_SEED).get("only");
  const board = solveOnBoard(regime, "share")["only"];
  if (!measured || !board) return;
  const placesMs =
    (((capacity.queueCapacity ?? 0) + (capacity.concurrency ?? 0)) / capacity.replicaCapacityRps) *
    1000;
  console.log(
    `   ${componentId.padEnd(20)} ${pad(rps.toFixed(0), 8)} ${pad(measured.answeredRps.toFixed(0), 26)} ${pad(measured.p50Ms.toFixed(0), 5)} ms ${pad((board.offeredRps * (1 - board.errorRate)).toFixed(0), 15)} ${pad(board.latencyP50Ms.toFixed(0), 5)} ms ${pad(placesMs.toFixed(0), 11)} ms`,
  );
});
