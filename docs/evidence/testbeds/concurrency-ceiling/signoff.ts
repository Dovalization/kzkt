// The numbers of step 2 of phase 56, for the sign-off. It solves each shipped design and the two
// retried trees of the bench at each rung, and writes every node's figures to a JSON file. Run it
// once on the solver before the change and once after, then compare the two files:
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/signoff.ts dump <file>
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/signoff.ts compare <before> <after>
//
// The retried trees are here because they have more than one fixed point past the ceiling of
// their root, and no shipped design does: a change that picks the other one moves nothing else.
//
// The rungs are the nine of the headroom ladder, and the traffic slider takes 64 positions. A
// design can lose its steady state between two rungs, and this file does not show that. Run
// `model-trust/one-edit-sweep.ts` and `model-trust/starter-levels.ts` with it.
import { readFileSync, writeFileSync } from "node:fs";

import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver/solve";
import { solveBreakingPoints } from "kzkt/simulation/traffic-sweep";

import { benchWorkload, retriedTree } from "../../../../tests/bench/designs";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const components = buildComponentRegistry();
const RUNGS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16];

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
  ...[51, 251].map((nodeCount) => ({
    name: `bench: retried tree of ${String(nodeCount)}`,
    design: retriedTree(nodeCount),
    workload: benchWorkload,
  })),
];

interface NodeFigures {
  label: string;
  servedRps: number;
  errorPercent: number;
  p50Ms: number;
  p99Ms: number;
  status: string;
}

interface FirstBreak {
  design: string;
  label: string;
  atTrafficFactor: number;
  status: string;
}

interface Dump {
  solves: Solved[];
  firstBreaks: FirstBreak[];
}

interface Solved {
  design: string;
  rung: number;
  outcome: string;
  iterations: number;
  milliseconds: number;
  nodes: Record<string, NodeFigures>;
}

const dump = (file: string): void => {
  const solved: Solved[] = shipped.flatMap(({ name, design, workload }) =>
    RUNGS.map((rung) => {
      const started = performance.now();
      const result = solve(
        { design, workload, registryVersion: "signoff", trafficFactor: rung },
        { components },
      );
      const milliseconds = performance.now() - started;
      const nodes = Object.fromEntries(
        design.nodes.flatMap((node) => {
          const state = result.nodes[node.id];
          if (!state) return [];
          return [
            [
              node.id,
              {
                label: node.label ?? node.id,
                servedRps: state.throughputRps,
                errorPercent: state.errorRate * 100,
                p50Ms: state.latencyP50Ms,
                p99Ms: state.latencyP99Ms,
                status: state.status,
              },
            ],
          ];
        }),
      );
      return {
        design: name,
        rung,
        outcome: result.status,
        iterations: result.iterations,
        milliseconds,
        nodes,
      };
    }),
  );
  const firstBreaks: FirstBreak[] = shipped.flatMap(({ name, design, workload }) => {
    const [first] = solveBreakingPoints(
      { design, workload, registryVersion: "signoff" },
      components,
    );
    if (!first) return [];
    const label = design.nodes.find((node) => node.id === first.nodeId)?.label ?? first.nodeId;
    return [{ design: name, label, atTrafficFactor: first.atTrafficFactor, status: first.status }];
  });
  const dumped: Dump = { solves: solved, firstBreaks };
  writeFileSync(file, JSON.stringify(dumped, null, 1));
  console.log(`${solved.length} solves written to ${file}`);
};

const isMoved = (before: number, after: number): boolean =>
  Math.abs(after - before) > 1e-6 * Math.max(1, Math.abs(before));

const figure = (value: number): string =>
  Math.abs(value) >= 100 ? value.toFixed(0) : value.toPrecision(3);

const compare = (beforeFile: string, afterFile: string): void => {
  const beforeDump = JSON.parse(readFileSync(beforeFile, "utf8")) as Dump;
  const afterDump = JSON.parse(readFileSync(afterFile, "utf8")) as Dump;
  const before = beforeDump.solves;
  const after = afterDump.solves;
  const key = (solved: Solved): string => `${solved.design} @${solved.rung}`;
  const beforeByKey = new Map(before.map((solved) => [key(solved), solved]));

  const rows = after.flatMap((afterSolve) => {
    const beforeSolve = beforeByKey.get(key(afterSolve));
    if (!beforeSolve) return [];
    return Object.entries(afterSolve.nodes).flatMap(([nodeId, afterNode]) => {
      const beforeNode = beforeSolve.nodes[nodeId];
      if (!beforeNode) return [];
      const fields = ["servedRps", "errorPercent", "p50Ms", "p99Ms"] as const;
      const isChanged =
        fields.some((field) => isMoved(beforeNode[field], afterNode[field])) ||
        beforeNode.status !== afterNode.status;
      if (!isChanged) return [];
      const cells = fields.map(
        (field) => `${figure(beforeNode[field])} → ${figure(afterNode[field])}`,
      );
      return [
        `| ${afterSolve.design} | ${afterSolve.rung}× | ${afterNode.label} | ${cells.join(" | ")} | ${beforeNode.status} → ${afterNode.status} |`,
      ];
    });
  });

  console.log("## Each node that moves\n");
  console.log(
    "| Design | Rung | Node | Answered (rps) | Errors (%) | p50 (ms) | p99 (ms) | Status |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- |");
  rows.forEach((row) => console.log(row));
  console.log(`\n${rows.length} node-rungs move.\n`);

  console.log("## Rounds and time of each solve\n");
  const unsettled = after.filter((solved) => solved.outcome !== "converged");
  const wasSettled = (solved: Solved): boolean =>
    beforeByKey.get(key(solved))?.outcome === "converged";
  const sum = (solves: Solved[], read: (solved: Solved) => number): number =>
    solves.reduce((total, solved) => total + read(solved), 0);
  const moreRounds = after.filter(
    (solved) => solved.iterations > (beforeByKey.get(key(solved))?.iterations ?? 0),
  );
  console.log(
    `Rounds, all solves: ${sum(before, (solved) => solved.iterations)} before, ${sum(after, (solved) => solved.iterations)} after.`,
  );
  console.log(
    `Time, all solves: ${sum(before, (solved) => solved.milliseconds).toFixed(0)} ms before, ${sum(after, (solved) => solved.milliseconds).toFixed(0)} ms after.`,
  );
  console.log(`Solves with more rounds than before: ${moreRounds.length} of ${after.length}.`);
  moreRounds.forEach((solved) =>
    console.log(
      `  ${key(solved)}: ${beforeByKey.get(key(solved))?.iterations} → ${solved.iterations}`,
    ),
  );
  console.log(`Solves that do not settle: ${unsettled.length}.`);
  unsettled.forEach((solved) =>
    console.log(
      `  ${key(solved)}: ${solved.outcome}${wasSettled(solved) ? ", settled before" : ""}`,
    ),
  );

  console.log("\n## The first node that breaks\n");
  console.log("| Design | Before | After |");
  console.log("| --- | --- | --- |");
  const describe = (point: FirstBreak | undefined): string =>
    point ? `${point.label} at ${point.atTrafficFactor}×, ${point.status}` : "nothing breaks";
  const designs = [...new Set(after.map((solved) => solved.design))];
  designs.forEach((design) => {
    const beforePoint = beforeDump.firstBreaks.find((point) => point.design === design);
    const afterPoint = afterDump.firstBreaks.find((point) => point.design === design);
    console.log(`| ${design} | ${describe(beforePoint)} | ${describe(afterPoint)} |`);
  });
};

const [command, firstFile, secondFile] = process.argv.slice(2);
if (command === "dump" && firstFile) dump(firstFile);
else if (command === "compare" && firstFile && secondFile) compare(firstFile, secondFile);
else throw new Error("usage: signoff.ts dump <file> | compare <before> <after>");
