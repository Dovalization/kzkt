// Solves one design file and prints what the board shows, and what it does not: the headline
// p50 and cost, the wait of each request type at its entry, and the state of each node.
//
//   pnpm exec tsx docs/evidence/testbeds/product-audit/solve-design-file.ts <file> [traffic multiplier]
//
// The audit uses it to check a figure on the board against the solver, on the exact file that
// the board committed.
import { readFileSync } from "node:fs";

import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";

const [path, multiplierArgument] = process.argv.slice(2);
if (!path) throw new Error("usage: solve-design-file.ts <file> [traffic multiplier]");

const trafficFactor = multiplierArgument ? Number(multiplierArgument) : 1;
const components = buildComponentRegistry();
const document = parseDesignText(readFileSync(path, "utf8")).document;
const design = fromDesignDocument(document);
const workload = toWorkload(document);
if (!workload) throw new Error(`${path} declares no workload`);

const solution = solve(
  { design, workload, registryVersion: "audit", trafficFactor },
  { components },
);
const milliseconds = (value: number): string => `${value.toFixed(1)} ms`;
const percent = (fraction: number): string => `${(fraction * 100).toFixed(1)}%`;

console.log(`${design.title} at ${trafficFactor.toString()}×, ${solution.status}`);
console.log(
  `headline: p50 ${milliseconds(solution.system.p50)}, p95 ${milliseconds(solution.system.p95)}, p99 ${milliseconds(solution.system.p99)}, errors ${percent(solution.system.errorRate)}, cost ${solution.system.costUnits.toFixed(2)} units`,
);

const sources = new Set(workload.requestClasses.map((segment) => segment.entryNodeId));
design.edges
  .filter((edge) => sources.has(edge.from.nodeId))
  .forEach((edge) => {
    const state = solution.edges[edge.id];
    Object.entries(state?.byRequestClass ?? {}).forEach(([segmentId, reading]) => {
      if (!reading.waitMs || reading.baseRps === 0) return;
      const label =
        workload.requestClasses.find((segment) => segment.id === segmentId)?.label ?? segmentId;
      console.log(
        `entry ${edge.from.nodeId} → ${edge.to.nodeId}, ${label}: p50 ${milliseconds(reading.waitMs.p50)}, p99 ${milliseconds(reading.waitMs.p99)}, ${reading.baseRps.toFixed(0)} rps`,
      );
    });
  });

design.nodes.forEach((node) => {
  const state = solution.nodes[node.id];
  if (!state) return;
  console.log(
    `  ${(node.label ?? node.id).padEnd(18)} ${node.componentId.padEnd(20)} ×${state.replicas.toString().padEnd(3)} util ${percent(state.utilisation).padStart(7)}  ${state.status.padEnd(9)} p99 ${milliseconds(state.latencyP99Ms).padStart(10)}  cost ${state.costUnits.toFixed(2)}`,
  );
});

const findings = collectFindings(
  buildRuleRegistry(),
  buildRuleContext(design, solution, components, workload),
);
console.log(`findings: ${findings.map((finding) => finding.ruleId).join(", ") || "none"}`);
