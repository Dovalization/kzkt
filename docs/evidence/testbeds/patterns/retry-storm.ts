/**
 * Pattern P1 of `docs/evidence/scope-patterns.md`: a retry storm that outlives its trigger.
 * The numbers are the example of Bronson et al., "Metastable Failures in Distributed Systems"
 * (HotOS 2021), §2.1: a store that holds 300 requests a second, a caller that retries once after a
 * 1 s timeout, a system stuck at 280 rps after a short trigger, and recovery only below 150 rps.
 *
 *   pnpm exec tsx docs/evidence/testbeds/patterns/retry-storm.ts
 *
 * For each rate it solves from a calm start and from a storm start, as the recovery figure does,
 * and prints what reaches the store and what the caller answers. Then it does the same with a
 * retry budget of 0.1, which is pattern P3.
 */
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import type { Design } from "kzkt/design/design";

const STORE_RATE = 300;
const RATES = [100, 145, 150, 200, 250, 270, 272, 275, 280];

const designWith = (retryBudget: number | undefined): Design => ({
  title: "retry storm",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "app", componentId: "app-server", replicas: 50 },
    {
      id: "db",
      componentId: "sql-store",
      replicas: 1,
      params: { replicaCapacityRps: STORE_RATE, serviceTimeP50Ms: 80, serviceTimeP99Ms: 300 },
    },
  ],
  edges: [
    {
      id: "client->app",
      from: { nodeId: "client" },
      to: { nodeId: "app" },
      mode: "sync",
      fanout: 1,
    },
    {
      id: "app->db",
      from: { nodeId: "app" },
      to: { nodeId: "db" },
      mode: "sync",
      fanout: 1,
      timeoutMs: 1000,
      retry: { attempts: 2, ...(retryBudget === undefined ? {} : { budget: retryBudget }) },
    },
  ],
});

const solveAt = (design: Design, rps: number, from: "calm" | "storm") =>
  solve(
    { design, workload: { ...buildDefaultWorkload("client"), rps }, registryVersion: "patterns" },
    { components: COMPONENT_REGISTRY, from },
  );

for (const retryBudget of [undefined, 0.1]) {
  const design = designWith(retryBudget);
  console.log(`\nretry budget: ${retryBudget === undefined ? "none" : String(retryBudget)}`);
  console.log("rps   start  db offered  db util  app errors  settled");
  for (const rps of RATES) {
    for (const from of ["calm", "storm"] as const) {
      const result = solveAt(design, rps, from);
      const db = result.nodes.db;
      const app = result.nodes.app;
      console.log(
        [
          String(rps).padEnd(5),
          from.padEnd(6),
          (db?.offeredRps ?? 0).toFixed(0).padStart(10),
          `${((db?.utilisation ?? 0) * 100).toFixed(0)}%`.padStart(8),
          `${((app?.errorRate ?? 0) * 100).toFixed(1)}%`.padStart(11),
          String(result.outcome ?? "").padStart(8),
        ].join(" "),
      );
    }
  }
}
