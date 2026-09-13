// Writes the stress designs of step 7 as design files: a tree at five sizes, a deep chain, a wide
// fan-out, a cycle with retries on each edge, and a workload of 20 request types. Each design has a
// layout, because a design file with no layout opens as one row (A24).
//
//   pnpm exec tsx docs/evidence/testbeds/product-audit/generate-stress-designs.ts <folder>
//
// The tree comes from `tests/bench/designs.ts`, so the app and `pnpm bench` time the same shape.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import type { WorkloadInput } from "kzkt/simulation/workload";

import { benchWorkload, tree } from "../../../../tests/bench/designs";

const [outputFolder] = process.argv.slice(2);
if (!outputFolder) throw new Error("usage: generate-stress-designs.ts <folder>");

// A card is 192 world units square and keeps one grid step of 24 from the next one.
const columnSpacing = 240;
const rowSpacing = 216;
const benchRowSpacing = 168;
const client: NodeInstance = { id: "client", component: "traffic.client", replicas: 1 };

// The bench tree puts its rows 168 units apart, so a card overlaps the card below it by 24.
const respaced = (design: Design): Design => ({
  ...design,
  layout: Object.fromEntries(
    Object.entries(design.layout ?? {}).map(([nodeId, position]) => [
      nodeId,
      { ...position, y: (position.y / benchRowSpacing) * rowSpacing },
    ]),
  ),
});

const syncEdge = (id: string, from: string, to: string): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout: 1,
});

const chain = (length: number): Design => {
  const nodes = Array.from({ length }, (_, index): NodeInstance => ({
    id: `n${index.toString()}`,
    component: index === length - 1 ? "storage.nosql" : "compute.app_server",
    replicas: 4,
  }));
  const edges = nodes.map((node, index) =>
    syncEdge(
      `e${index.toString()}`,
      index === 0 ? "client" : `n${(index - 1).toString()}`,
      node.id,
    ),
  );
  const layout = Object.fromEntries(
    nodes.map((node, index) => [node.id, { x: (index + 1) * columnSpacing, y: 0 }]),
  );

  return {
    schema: "sdc/design@1",
    title: `Stress: a chain of ${length.toString()} calls`,
    nodes: [client, ...nodes],
    edges,
    layout: { client: { x: 0, y: 0 }, ...layout },
  };
};

const wideFanOut = (width: number): Design => {
  const hub: NodeInstance = { id: "hub", component: "compute.app_server", replicas: 8 };
  const leaves = Array.from({ length: width }, (_, index): NodeInstance => ({
    id: `leaf${index.toString()}`,
    component: "storage.nosql",
    replicas: 3,
  }));
  const leavesPerRow = 10;
  const layout = Object.fromEntries(
    leaves.map((leaf, index) => [
      leaf.id,
      {
        x: (index % leavesPerRow) * columnSpacing,
        y: (Math.floor(index / leavesPerRow) + 2) * rowSpacing,
      },
    ]),
  );

  return {
    schema: "sdc/design@1",
    title: `Stress: one service calling ${width.toString()} stores`,
    nodes: [client, hub, ...leaves],
    edges: [
      syncEdge("e-hub", "client", "hub"),
      ...leaves.map((leaf, index) => syncEdge(`e${index.toString()}`, "hub", leaf.id)),
    ],
    layout: { client: { x: 0, y: 0 }, hub: { x: 0, y: rowSpacing }, ...layout },
  };
};

const retriedCycle = (size: number): Design => {
  const nodes = Array.from({ length: size }, (_, index): NodeInstance => ({
    id: `n${index.toString()}`,
    component: "compute.app_server",
    replicas: 4,
  }));
  const loopEdges = nodes.map((node, index) => ({
    ...syncEdge(`e${index.toString()}`, node.id, `n${((index + 1) % size).toString()}`),
    retry: { attempts: 3 },
    timeoutMs: 200,
  }));
  const radius = 360;
  const layout = Object.fromEntries(
    nodes.map((node, index) => {
      const angle = (2 * Math.PI * index) / size - Math.PI / 2;
      return [
        node.id,
        {
          x: Math.round((columnSpacing * 2 + radius * Math.cos(angle)) / 24) * 24,
          y: Math.round((radius + radius * Math.sin(angle)) / 24) * 24,
        },
      ];
    }),
  );

  return {
    schema: "sdc/design@1",
    title: `Stress: a loop of ${size.toString()} services that retry`,
    nodes: [client, ...nodes],
    edges: [syncEdge("e-entry", "client", "n0"), ...loopEdges],
    layout: { client: { x: 0, y: radius }, ...layout },
  };
};

const manyRequestTypes = (count: number): WorkloadInput => ({
  rps: benchWorkload.rps,
  segments: Array.from({ length: count }, (_, index) => ({
    id: `type-${(index + 1).toString()}`,
    label: `Request type ${(index + 1).toString()}`,
    source: "client",
    kind: index % 2 === 0 ? ("read" as const) : ("write" as const),
    rate: { share: 1 / count },
  })),
});

const titled = (design: Design, title: string): Design => ({ ...design, title });

const stressDesigns: readonly { name: string; design: Design; workload: WorkloadInput }[] = [
  ...[25, 100, 250, 500, 1000].map((nodeCount) => ({
    name: `tree-${nodeCount.toString()}`,
    design: titled(respaced(tree(nodeCount)), `Stress: a tree of ${nodeCount.toString()} nodes`),
    workload: benchWorkload,
  })),
  { name: "chain-20", design: chain(20), workload: benchWorkload },
  { name: "fan-out-50", design: wideFanOut(50), workload: benchWorkload },
  { name: "cycle-5", design: retriedCycle(5), workload: benchWorkload },
  {
    name: "request-types-20",
    design: titled(respaced(tree(25)), "Stress: 20 request types on a tree of 25 nodes"),
    workload: manyRequestTypes(20),
  },
];

mkdirSync(outputFolder, { recursive: true });
stressDesigns.forEach(({ name, design, workload }) => {
  const path = join(outputFolder, `${name}.design.yaml`);
  writeFileSync(path, toDesignText(toDesignDocument(design, workload)));
  console.log(
    `${path}: ${design.nodes.length.toString()} nodes, ${design.edges.length.toString()} edges`,
  );
});
