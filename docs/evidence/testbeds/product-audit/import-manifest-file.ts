// Imports one Kubernetes manifest set the way the import form does, and prints what the board
// gets: each node with its component and replicas, each edge, and the skip list. Then it solves
// the design at 1× on the workload that the form attaches, and prints the headline, the rate at
// each entry edge and a count of node states.
//
//   pnpm exec tsx docs/evidence/testbeds/product-audit/import-manifest-file.ts <file>
//
// The audit uses it to check the board's import against the importer, on the exact file that it
// pasted into the form.
import { readFileSync } from "node:fs";

import { importManifests } from "kzkt/design/kubernetes-import/import-manifests";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

const [path] = process.argv.slice(2);
if (!path) throw new Error("usage: import-manifest-file.ts <file>");

let nextNodeNumber = 0;
const result = importManifests(
  () => `node-${(++nextNodeNumber).toString()}`,
  readFileSync(path, "utf8"),
);
const { design } = result;
const { nodes, edges } = design;
const labelOf = (nodeId: string): string => {
  const node = nodes.find((candidate) => candidate.id === nodeId);
  if (node?.componentId === "client") return "Client";
  return node?.label ?? nodeId;
};

console.log(
  `${nodes.length.toString()} nodes, ${edges.length.toString()} edges, ${result.skipped.length.toString()} skipped${result.skipped.length > 0 ? `: ${result.skipped.join(", ")}` : ""}`,
);
nodes.forEach((node) => {
  console.log(
    `  node ${labelOf(node.id).padEnd(24)} ${node.componentId.padEnd(20)} ×${node.replicas.toString()}`,
  );
});
edges.forEach((edge) => {
  console.log(`  edge ${labelOf(edge.from.nodeId)} → ${labelOf(edge.to.nodeId)} (${edge.mode})`);
});

// The form builds its workload from the first node, which the importer makes the client.
const [client] = nodes;
if (!client) throw new Error(`${path} imported to no node`);

const workload = buildDefaultWorkload(client.id);
const solution = solve(
  { design, workload, registryVersion: "audit", trafficFactor: 1 },
  { components: buildComponentRegistry() },
);
console.log(
  `at 1× on the default workload of ${workload.rps.toString()} rps: p99 ${solution.system.p99.toFixed(1)} ms, errors ${(solution.system.errorRate * 100).toFixed(1)}%`,
);
edges
  .filter((edge) => edge.from.nodeId === client.id)
  .forEach((edge) => {
    const offeredRps = Object.values(solution.edges[edge.id]?.byRequestClass ?? {}).reduce(
      (sum, reading) => sum + reading.baseRps,
      0,
    );
    console.log(`  entry ${labelOf(edge.to.nodeId)}: ${offeredRps.toFixed(0)} rps`);
  });

const nodeCountByStatus = new Map<string, number>();
nodes.forEach((node) => {
  const status = solution.nodes[node.id]?.status ?? "no state";
  nodeCountByStatus.set(status, (nodeCountByStatus.get(status) ?? 0) + 1);
});
console.log(
  `node states: ${[...nodeCountByStatus].map(([status, count]) => `${count.toString()} ${status}`).join(", ")}`,
);
