// A rate where the load map of the solver has no fixed point. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/model-trust/autoscale-step.ts
//
// `api` (2 to 16 replicas) calls `db` (1 to 8 replicas) with 3 attempts and a timeout of 40 ms.
// The db adds a replica when its load passes a step. Below the step, its timeouts add retries, so
// the next round offers it more than this round. Above the step, a second replica stops most of
// the retries, so the next round offers it less. The map then jumps across the diagonal, and no
// load is a fixed point. The solve then keeps the larger fleet and solves once more. `MODEL.md` §8 item 30.
//
// Part 1 solves each traffic factor from 0.50 to 0.60 in steps of 0.002. It gives each solve that
// does not settle, or that took more than 64 rounds because it solved again with a floor.
// Part 2 holds `api` at its settled load, offers the db a load `x`, and gives the load that the
// next round offers it, `F(x)`, with the nominal rate of the db at `x`.
import { buildComponentRegistry } from "kzkt/registry/loader";
import {
  buildDesignIndex,
  getCapacityAt,
  getEntryRates,
  toRequestClassIds,
} from "kzkt/simulation/solver/design-index";
import { advanceIteration } from "kzkt/simulation/solver/graph";
import { solve } from "kzkt/simulation/solver/solve";
import { toWriteRequestClassIds } from "kzkt/simulation/workload";

import { benchWorkload } from "../../../../tests/bench/designs";

import type { Design } from "kzkt/design/design";
import type { RequestClassRates } from "kzkt/simulation/solver/by-request-class";

const components = buildComponentRegistry();
const design: Design = {
  title: "An autoscaled chain with retries",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 2, autoscale: { maxReplicas: 16 } },
    { id: "db", componentId: "sql-store", replicas: 1, autoscale: { maxReplicas: 8 } },
  ],
  edges: [
    { id: "e1", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
    {
      id: "e2",
      from: { nodeId: "api" },
      to: { nodeId: "db" },
      mode: "sync",
      fanout: 1,
      timeoutMs: 40,
      retry: { attempts: 3 },
    },
  ],
};

const total = (rates: RequestClassRates | undefined): number =>
  [...(rates?.values() ?? [])].reduce((sum, rate) => sum + rate, 0);

console.log(
  "1. Each traffic factor where the solve does not settle, or solves again with a floor.\n",
);
const MAX_ROUNDS = 64;
const factors = Array.from({ length: 51 }, (_, index) => 0.5 + index * 0.002);
const noted = factors.flatMap((trafficFactor) => {
  const result = solve(
    { design, workload: benchWorkload, registryVersion: "probe", trafficFactor },
    { components },
  );
  const dbReplicas = result.nodes.db?.replicas ?? Number.NaN;
  return result.status === "converged" && result.iterations <= MAX_ROUNDS
    ? []
    : [
        `   ${trafficFactor.toFixed(3)}  ${result.status}  ${String(result.iterations)} rounds  db on ${String(dbReplicas)} replicas`,
      ];
});
console.log(noted.length > 0 ? noted.join("\n") : "   Each solve settles in the first pass.");

const trafficFactor = 0.54;
const input = { design, workload: benchWorkload, registryVersion: "probe", trafficFactor };
const index = buildDesignIndex(design, components, toWriteRequestClassIds(benchWorkload));
const entries = getEntryRates(input, index);
const segmentIds = toRequestClassIds(input);
const nextRound = (offered: Map<string, RequestClassRates>): Map<string, RequestClassRates> =>
  new Map(advanceIteration(offered, index, entries, segmentIds, undefined).offered);
const db = index.nodes.get("db");
if (!db) throw new Error("no db");

const calm = new Map([...index.nodes.keys()].map((id) => [id, new Map(entries.get(id) ?? [])]));
const settled = Array.from({ length: 6 }).reduce<Map<string, RequestClassRates>>(
  (offered) => nextRound(offered),
  calm,
);
const dbRates = settled.get("db") ?? new Map<string, number>();
const dbShares = [...dbRates].map(([segmentId, rate]): [string, number] => [
  segmentId,
  rate / total(dbRates),
]);

console.log(
  `\n2. The map of the db at ${String(trafficFactor)}×, with api at ${total(settled.get("api")).toFixed(0)} rps.\n`,
);
console.log("       x     F(x)  side   nominal rate of the db");
Array.from({ length: 17 }, (_, index_) => 2700 + index_ * 12.5).forEach((load) => {
  const trial = new Map(settled);
  trial.set("db", new Map(dbShares.map(([segmentId, share]) => [segmentId, share * load])));
  const next = total(nextRound(trial).get("db"));
  console.log(
    `   ${load.toFixed(1).padStart(6)} ${next.toFixed(1).padStart(8)}  ${next > load ? "above" : "below"}  ${String(getCapacityAt(db, load).nominalRps).padStart(6)}`,
  );
});
