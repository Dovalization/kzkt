// The autoscaled chain of `autoscale-step.ts` across its steps, at three timeouts. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/model-trust/scaler-chain-sweep.ts dump <file>
//   pnpm exec tsx docs/evidence/testbeds/model-trust/scaler-chain-sweep.ts compare <before> <after>
//
// `dump` solves the chain from 0.3× to 4× in steps of 0.001, with a timeout of 30 ms, 40 ms and
// 60 ms on the call to the db. It gives the solves that do not settle and the solves that took a
// second pass. Run it on the solver before a change to the rule of `MODEL.md` §8 item 30 and
// after it. `compare` then counts the solves whose outcome, rounds or figures differ.
import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver/solve";
import { readFileSync, writeFileSync } from "node:fs";

import { benchWorkload } from "../../../../tests/bench/designs";

import type { Design } from "kzkt/design/design";

type Figures = readonly [
  status: string,
  replicas: number,
  offeredRps: number,
  servedRps: number,
  p50Ms: number,
  p99Ms: number,
];

interface Solve {
  timeoutMs: number;
  trafficFactor: number;
  outcome: string;
  rounds: number;
  nodes: Record<string, Figures>;
}

const TIMEOUTS_MS = [30, 40, 60];
const TRAFFIC_LEVELS = Array.from({ length: 3701 }, (_, index) =>
  Number((0.3 + index * 0.001).toFixed(3)),
);
const ROUNDS_OF_ONE_PASS = 64;

const chainWith = (timeoutMs: number): Design => ({
  title: "An autoscaled chain with retries",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 2, autoscale: { maxReplicas: 16 } },
    { id: "db", componentId: "sql-store", replicas: 1, autoscale: { maxReplicas: 8 } },
  ],
  edges: [
    {
      id: "client-api",
      from: { nodeId: "client" },
      to: { nodeId: "api" },
      mode: "sync",
      fanout: 1,
    },
    {
      id: "api-db",
      from: { nodeId: "api" },
      to: { nodeId: "db" },
      mode: "sync",
      fanout: 1,
      timeoutMs,
      retry: { attempts: 3 },
    },
  ],
});

const solveEachLevel = (): Solve[] => {
  const components = buildComponentRegistry();

  return TIMEOUTS_MS.flatMap((timeoutMs) => {
    const design = chainWith(timeoutMs);

    return TRAFFIC_LEVELS.map((trafficFactor) => {
      const result = solve(
        { design, workload: benchWorkload, registryVersion: "scaler-chain-sweep", trafficFactor },
        { components },
      );

      return {
        timeoutMs,
        trafficFactor,
        outcome: result.status,
        rounds: result.iterations,
        nodes: Object.fromEntries(
          Object.entries(result.nodes).map(([nodeId, node]): [string, Figures] => [
            nodeId,
            [
              node.status,
              node.replicas,
              node.offeredRps,
              node.throughputRps,
              node.latencyP50Ms,
              node.latencyP99Ms,
            ],
          ]),
        ),
      };
    });
  });
};

const read = (file: string): Solve[] => JSON.parse(readFileSync(file, "utf8")) as Solve[];
const nameOf = (each: Solve): string =>
  `${String(each.timeoutMs)} ms at ${String(each.trafficFactor)}×`;

const [command, firstFile, secondFile] = process.argv.slice(2);

if (command === "dump" && firstFile !== undefined) {
  const solves = solveEachLevel();
  writeFileSync(firstFile, JSON.stringify(solves));
  const unsettled = solves.filter((each) => each.outcome !== "converged");
  const secondPasses = solves.filter((each) => each.rounds > ROUNDS_OF_ONE_PASS);
  console.log(`${String(solves.length)} solves written to ${firstFile}`);
  console.log(`${String(secondPasses.length)} took a second pass`);
  console.log(`${String(unsettled.length)} do not settle`);
  unsettled.forEach((each) => console.log(`   ${nameOf(each)}: ${each.outcome}`));
} else if (command === "compare" && firstFile !== undefined && secondFile !== undefined) {
  const before = read(firstFile);
  const afterByName = new Map(read(secondFile).map((each) => [nameOf(each), each]));
  const different = before.filter((each) => {
    const other = afterByName.get(nameOf(each));
    return (
      other === undefined ||
      other.outcome !== each.outcome ||
      other.rounds !== each.rounds ||
      JSON.stringify(other.nodes) !== JSON.stringify(each.nodes)
    );
  });
  console.log(`${String(different.length)} of ${String(before.length)} solves differ.`);
  different.forEach((each) => {
    const other = afterByName.get(nameOf(each));
    console.log(
      `   ${nameOf(each)}: ${each.outcome} in ${String(each.rounds)} rounds → ${other?.outcome ?? "absent"} in ${String(other?.rounds ?? 0)} rounds`,
    );
  });
} else {
  console.log("usage: scaler-chain-sweep.ts dump <file> | compare <before> <after>");
}
