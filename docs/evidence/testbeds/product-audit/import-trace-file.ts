// Imports one OTLP trace export the way the import form does, with the registry, and prints what
// the board gets: each node with its component, replicas and measured service times, each edge
// with its mode and fan-out, the skip list, and the measured timings beside the registry's. Then
// it solves the design at 1× on the workload that the form attaches, and prints the headline and
// the state, usage and p99 of each node.
//
//   pnpm exec tsx docs/evidence/testbeds/product-audit/import-trace-file.ts <file> [lines|all] [entry rps]
//
// A collector's `file` exporter writes one export request per line. `lines` keeps only the first
// that many, so the audit can paste the same window into the form and check it here. `entry rps`
// replaces the 2,000 rps of the default workload, so O2 can solve at today's traffic.
import { readFileSync } from "node:fs";

import { importTraces } from "kzkt/design/otel-import/import-traces";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { listDeclaredValues } from "kzkt/simulation/solver/by-request-class";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

const [path, lineLimitArgument, entryRpsArgument] = process.argv.slice(2);
if (!path) throw new Error("usage: import-trace-file.ts <file> [lines|all] [entry rps]");

const allLines = readFileSync(path, "utf8").split("\n");
const keptLines =
  lineLimitArgument && lineLimitArgument !== "all"
    ? allLines.slice(0, Number(lineLimitArgument))
    : allLines;
const components = buildComponentRegistry();

let nextNodeNumber = 0;
const result = importTraces(
  () => `node-${(++nextNodeNumber).toString()}`,
  keptLines.join("\n"),
  components,
);
const { design } = result;
const { nodes, edges } = design;
const labelOf = (nodeId: string): string => {
  const node = nodes.find((candidate) => candidate.id === nodeId);
  if (node?.componentId === "client") return "Client";
  return node?.label ?? nodeId;
};

console.log(
  `${keptLines.filter((line) => line.trim()).length.toString()} export lines read. ${nodes.length.toString()} nodes, ${edges.length.toString()} edges, ${result.skipped.length.toString()} skipped${result.skipped.length > 0 ? `: ${result.skipped.join(", ")}` : ""}`,
);
nodes.forEach((node) => {
  const p50 = node.params?.["serviceTimeP50Ms"];
  const p99 = node.params?.["serviceTimeP99Ms"];
  const measured = Object.keys(node.provenance ?? {}).join(", ");
  console.log(
    `  node ${labelOf(node.id).padEnd(24)} ${node.componentId.padEnd(20)} ×${node.replicas.toString()}${p50 === undefined ? "" : `  p50 ${String(p50)} ms`}${p99 === undefined ? "" : `  p99 ${String(p99)} ms`}${measured ? `  (${measured} measured)` : ""}`,
  );
});
edges.forEach((edge) => {
  const fanout = listDeclaredValues(edge.fanout)[0];
  console.log(
    `  edge ${labelOf(edge.from.nodeId)} → ${labelOf(edge.to.nodeId)} (${edge.mode}${fanout === undefined ? "" : `, fan-out ${fanout.toFixed(2)}`})`,
  );
});
result.serviceTimes.forEach((timing) => {
  console.log(
    `  timed ${timing.label.padEnd(24)} ${timing.requestCount.toString().padStart(6)} spans  measured p50 ${timing.measured.serviceTimeP50Ms.toFixed(1)} / p99 ${timing.measured.serviceTimeP99Ms.toFixed(1)} ms  registry ${timing.assumed.serviceTimeP50Ms.toString()} / ${timing.assumed.serviceTimeP99Ms.toString()} ms`,
  );
});

// The form builds its workload from the first node, which the importer makes the client.
const [client] = nodes;
if (!client) throw new Error(`${path} imported to no node`);

const defaultWorkload = buildDefaultWorkload(client.id);
const workload = entryRpsArgument
  ? { ...defaultWorkload, rps: Number(entryRpsArgument) }
  : defaultWorkload;
const solution = solve(
  { design, workload, registryVersion: "audit", trafficFactor: 1 },
  { components },
);
console.log(
  `at 1× on ${entryRpsArgument ? "a" : "the default"} workload of ${workload.rps.toString()} rps: p99 ${solution.system.p99.toFixed(1)} ms, errors ${(solution.system.errorRate * 100).toFixed(1)}%`,
);
nodes.forEach((node) => {
  const state = solution.nodes[node.id];
  if (!state || node.id === client.id) return;
  console.log(
    `  ${labelOf(node.id).padEnd(24)} ${state.status.padEnd(9)} usage ${(state.utilisation * 100).toFixed(1).padStart(6)}%  p99 ${state.latencyP99Ms.toFixed(1).padStart(9)} ms`,
  );
});

const nodeCountByStatus = new Map<string, number>();
nodes.forEach((node) => {
  const status = solution.nodes[node.id]?.status ?? "no state";
  nodeCountByStatus.set(status, (nodeCountByStatus.get(status) ?? 0) + 1);
});
console.log(
  `node states: ${[...nodeCountByStatus].map(([status, count]) => `${count.toString()} ${status}`).join(", ")}`,
);
