// How often item 26 of `docs/reference/MODEL.md` §8 shows in the shipped designs: a full target
// that makes its caller refuse. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/item-26-reach.ts
//
// Part 1 is an estimate from the board's own terms, for the six starters and the four designs of
// the product audit, on the nine steps of the ladder. It counts each refused call again at no
// wait. It leaves out a refusal that the caller's own rate explains, and it cannot estimate a
// caller that fans out.
//
// Part 2 checks one case with the event simulation: the synchronous path of `ingest.write-path`
// at 3×, with the replicas that the board settles on.

import { readFileSync } from "node:fs";

import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { resolveCapacity } from "kzkt/simulation/solver/node";

import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";

const components = buildComponentRegistry();
const RUNGS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16];
const auditFolder = "docs/evidence/testbeds/product-audit";

const auditDesign = (file: string) => {
  const document = parseDesignText(
    readFileSync(`${auditFolder}/${file}.design.yaml`, "utf8"),
  ).document;
  const workload = toWorkload(document);
  if (!workload) throw new Error(`${file} declares no workload`);
  return { name: file, design: fromDesignDocument(document), workload };
};

const shipped = [
  ...[...buildScenarioRegistry().values()].map((scenario) => ({
    name: scenario.id,
    design: buildScenarioStarterDesign(scenario),
    workload: scenario.workload,
  })),
  ...["checkout-sync", "checkout-queued", "home-feed-fan-out-on-read", "filler"].map(auditDesign),
];

const term = (trace: { terms: { label: string; value: number }[] }, label: string): number =>
  trace.terms.find((entry) => entry.label === label)?.value ?? Number.NaN;

const rows = shipped.flatMap(({ name, design, workload }) =>
  RUNGS.flatMap((trafficFactor) => {
    const result = solve(
      { design, workload, registryVersion: "census", trafficFactor },
      { components },
    );
    return design.nodes.flatMap((node) => {
      const state = result.nodes[node.id];
      if (!state?.ceilingDerivation) return [];
      const callerRefused = 1 - state.throughputRps / state.offeredRps;
      const threads = term(state.ceilingDerivation, "threads");
      const meanHoldMs = term(state.ceilingDerivation, "meanHold");
      const fullTargets = design.edges.flatMap((edge) => {
        if (edge.from.nodeId !== node.id || edge.mode !== "sync") return [];
        const target = result.nodes[edge.to.nodeId];
        const edgeState = result.edges[edge.id];
        if (!target || !edgeState || target.offeredRps <= 0) return [];
        const targetRefused = 1 - target.throughputRps / target.offeredRps;
        if (targetRefused < 0.005) return [];
        const callsPerRequest =
          state.throughputRps > 0 ? edgeState.baseRps / state.throughputRps : 0;
        const waits = Object.values(edgeState.byRequestClass ?? {}).map(
          (segment) => segment.waitMs,
        );
        const waitP50 = waits[0]?.p50 ?? 0;
        const waitP99 = waits[0]?.p99 ?? 0;
        const sigma =
          waitP99 > waitP50 && waitP50 > 0 ? Math.log(waitP99 / waitP50) / 2.3263478740408408 : 0;
        const meanWaitMs = waitP50 * Math.exp(sigma ** 2 / 2);
        return [
          {
            target: edge.to.nodeId,
            targetRefused,
            callsPerRequest,
            overcountMs: callsPerRequest * targetRefused * meanWaitMs,
          },
        ];
      });
      if (fullTargets.length === 0) return [];
      const isFanOut = fullTargets.some((entry) => entry.callsPerRequest > 1.001);
      const component = components.get(node.componentId);
      const capacity = component ? resolveCapacity(node, component) : undefined;
      const replicas = state.replicas ?? node.replicas;
      const shedAbove = component?.baseline.shedAbove ?? 1;
      const rateAdmits =
        capacity && !capacity.isRateFromConcurrency
          ? capacity.replicaCapacityRps * replicas * shedAbove
          : Infinity;
      const rateRefused = Math.max(0, 1 - rateAdmits / state.offeredRps);
      const admittedByRate = Math.min(state.offeredRps, rateAdmits);
      const correctedHoldMs =
        meanHoldMs - fullTargets.reduce((sum, entry) => sum + entry.overcountMs, 0);
      const boardNeed = (admittedByRate * meanHoldMs) / 1000;
      const correctedNeed = (admittedByRate * correctedHoldMs) / 1000;
      const verdict = isFanOut
        ? "fan-out, not estimated"
        : callerRefused <= rateRefused + 0.005
          ? "own rate is the limit"
          : boardNeed < threads
            ? "pool is not the limit"
            : correctedNeed < threads
              ? "ITEM 26 FILLS THE POOL"
              : "pool full anyway";
      return [
        {
          design: name,
          rung: trafficFactor,
          caller: node.id.slice(0, 12),
          callerRefused: `${(callerRefused * 100).toFixed(1)}%`,
          byRate: `${(rateRefused * 100).toFixed(1)}%`,
          targets: fullTargets
            .map(
              (entry) => `${entry.target.slice(0, 12)} ${(entry.targetRefused * 100).toFixed(1)}%`,
            )
            .join(", "),
          threads,
          boardNeed: Math.round(boardNeed),
          correctedNeed: isFanOut ? "" : Math.round(correctedNeed),
          verdict,
        },
      ];
    });
  }),
);
console.table(rows);
const byDesign = new Map<string, Map<string, number[]>>();
rows.forEach((row) => {
  const verdicts = byDesign.get(row.design) ?? new Map<string, number[]>();
  verdicts.set(row.verdict, [...(verdicts.get(row.verdict) ?? []), row.rung]);
  byDesign.set(row.design, verdicts);
});
byDesign.forEach((verdicts, design) =>
  console.log(
    design.padEnd(28),
    [...verdicts].map(([verdict, rungs]) => `${verdict}: ${rungs.join(", ")}×`).join(" | "),
  ),
);

const SHARE_OF_INGEST_THAT_CALLS_EVENTS = 0.97;

const ingestPath: Regime = {
  name: "ingest-path",
  subject: "limits",
  about: "The synchronous path of ingest.write-path at 3×, with its settled replicas.",
  services: [
    {
      id: "gateway",
      component: "api-gateway",
      replicas: 2,
      calls: [{ target: "ingest", probability: 1, count: 1 }],
      callOrder: "sequence",
    },
    {
      id: "ingest",
      component: "app-server",
      replicas: 9,
      calls: [{ target: "events", probability: SHARE_OF_INGEST_THAT_CALLS_EVENTS, count: 1 }],
      callOrder: "sequence",
    },
    { id: "events", component: "nosql-store", replicas: 1, calls: [], callOrder: "sequence" },
  ],
  rps: 18000,
  seconds: 40,
  warmUpSeconds: 15,
};

const boardStates = solveOnBoard(ingestPath, "fanout");
const measuredRuns = simulate(ingestPath, EVENT_SIMULATION_SEED);
const asPercent = (share: number): string => `${(share * 100).toFixed(1)}%`;
const pathIds = ["gateway", "ingest", "events"] as const;

console.log("\ningest.write-path at 3×, the board against the event simulation");
console.table(
  pathIds.map((id, index) => {
    const boardState = boardStates[id];
    const measured = measuredRuns.get(id);
    const nextId = pathIds[index + 1];
    const nextMeasured = nextId ? measuredRuns.get(nextId) : undefined;
    if (!boardState || !measured) throw new Error(`no figures for ${id}`);
    const shareThatCallsNext = id === "ingest" ? SHARE_OF_INGEST_THAT_CALLS_EVENTS : 1;
    // The event simulation does not report what a node refuses. What reaches the next node,
    // over the share that calls it, is what this node served.
    const measuredRefused = nextMeasured
      ? Math.max(0, 1 - nextMeasured.offeredRps / shareThatCallsNext / measured.offeredRps)
      : 1 - measured.answeredRps / measured.offeredRps;
    return {
      node: id,
      boardRefuses: asPercent(1 - boardState.throughputRps / boardState.offeredRps),
      measuredRefuses: asPercent(measuredRefused),
      boardP50Ms: Math.round(boardState.latencyP50Ms),
      measuredP50Ms: Math.round(measured.p50Ms),
    };
  }),
);
