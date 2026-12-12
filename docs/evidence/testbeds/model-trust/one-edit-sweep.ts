// Each design that is one edit of a starter, at 96 traffic levels. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/model-trust/one-edit-sweep.ts dump <file>
//   pnpm exec tsx docs/evidence/testbeds/model-trust/one-edit-sweep.ts compare <before> <after>
//
// An edit gives one node 2, 4, 8 or 16 times its replicas, or half of them. Where the node has a
// scaler, the same fleets are also there with no scaler. An edit also gives one node a tenth of
// its rate, where its component has a setting for the rate. And an edit gives one node a queue of
// 32 places, where its queue is longer. No component has a setting for the queue yet, so that
// design takes a copy of the component.
//
// `dump` solves each design from 0.25× to 24× in steps of 0.25, and it gives the solves that do
// not settle. Run it on the solver before a change and after it. `compare` then gives each solve
// whose outcome or figures differ, and it keeps the solves that settle on both sides apart from
// the others. It compares the designs that the two dumps share. `MODEL.md` §8 item 31.
import { readFileSync, writeFileSync } from "node:fs";

import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { resolveCapacity } from "kzkt/simulation/solver";
import { solve } from "kzkt/simulation/solver/solve";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

type Figures = readonly [
  status: string,
  offeredRps: number,
  servedRps: number,
  p99Ms: number,
  replicas: number,
];

interface Solve {
  design: string;
  trafficFactor: number;
  outcome: string;
  rounds: number;
  nodes: Record<string, Figures>;
}

const TRAFFIC_LEVELS = Array.from({ length: 96 }, (_, index) => 0.25 + index * 0.25);
const MORE_REPLICAS = [2, 4, 8, 16];
const RATE_DIVISOR = 10;
const SHORT_QUEUE_DEPTH = 32;
const SAME_FIGURE = 1e-6;

type Components = ReadonlyMap<string, ComponentDefinition>;

interface Edit {
  name: string;
  design: Design;
  components: Components;
}

const editsOf = (starter: Design, registry: Components): Edit[] => {
  const withNode = (next: Design["nodes"][number]): Design => ({
    ...starter,
    nodes: starter.nodes.map((node) => (node.id === next.id ? next : node)),
  });

  return [
    { name: "as shipped", design: starter, components: registry },
    ...starter.nodes
      .filter((node) => node.componentId !== "client")
      .flatMap((node): Edit[] => {
        const { autoscale: _removed, ...fixed } = node;
        const component = registry.get(node.componentId);
        const hasRateSetting = component?.params.some((spec) => spec.key === "replicaCapacityRps");
        const shortQueueComponentId = `${node.componentId}.queue-${String(SHORT_QUEUE_DEPTH)}`;
        return [
          ...MORE_REPLICAS.map((times) => ({
            name: `${node.id} ×${String(times)}`,
            design: withNode({ ...node, replicas: node.replicas * times }),
            components: registry,
          })),
          ...(node.replicas > 1
            ? [
                {
                  name: `${node.id} ÷2`,
                  design: withNode({ ...node, replicas: Math.floor(node.replicas / 2) }),
                  components: registry,
                },
              ]
            : []),
          ...(node.autoscale
            ? [1, ...MORE_REPLICAS].map((times) => ({
                name: `${node.id} ×${String(times)}, no scaler`,
                design: withNode({ ...fixed, replicas: node.replicas * times }),
                components: registry,
              }))
            : []),
          ...(component && hasRateSetting === true
            ? [
                {
                  name: `${node.id} rate ÷${String(RATE_DIVISOR)}`,
                  design: withNode({
                    ...node,
                    params: {
                      ...node.params,
                      replicaCapacityRps:
                        resolveCapacity(node, component).replicaCapacityRps / RATE_DIVISOR,
                    },
                  }),
                  components: registry,
                },
              ]
            : []),
          ...(component && (component.baseline.queueCapacity ?? 0) > SHORT_QUEUE_DEPTH
            ? [
                {
                  name: `${node.id} queue ${String(SHORT_QUEUE_DEPTH)}`,
                  design: withNode({ ...node, componentId: shortQueueComponentId }),
                  components: new Map([
                    ...registry,
                    [
                      shortQueueComponentId,
                      {
                        ...component,
                        id: shortQueueComponentId,
                        baseline: { ...component.baseline, queueCapacity: SHORT_QUEUE_DEPTH },
                      },
                    ],
                  ]),
                },
              ]
            : []),
        ];
      }),
  ];
};

const dump = (): Solve[] => {
  const registry = buildComponentRegistry();

  return [...buildScenarioRegistry()].flatMap(([scenarioId, scenario]) =>
    editsOf(buildScenarioStarterDesign(scenario), registry).flatMap(
      ({ name, design, components }) =>
        TRAFFIC_LEVELS.map((trafficFactor) => {
          const result = solve(
            { design, workload: scenario.workload, registryVersion: "probe", trafficFactor },
            { components },
          );
          return {
            design: `${scenarioId}, ${name}`,
            trafficFactor,
            outcome: result.status,
            rounds: result.iterations,
            nodes: Object.fromEntries(
              Object.entries(result.nodes).map(([nodeId, node]): [string, Figures] => [
                nodeId,
                [
                  node.status,
                  node.offeredRps,
                  node.throughputRps,
                  node.latencyP99Ms,
                  node.replicas,
                ],
              ]),
            ),
          };
        }),
    ),
  );
};

/** One line for each design: how many of `solves` it has, and the traffic levels they span. */
const byDesign = (solves: readonly Solve[]): string[] => {
  const levels = new Map<string, number[]>();
  solves.forEach(({ design, trafficFactor }) => {
    levels.set(design, [...(levels.get(design) ?? []), trafficFactor]);
  });

  return [...levels].map(
    ([design, factors]) =>
      `   ${design}: ${String(factors.length)} levels, ${String(Math.min(...factors))}× to ${String(Math.max(...factors))}×`,
  );
};

const isSame = (before: Solve, after: Solve): boolean =>
  Object.entries(before.nodes).every(([nodeId, [status, ...figures]]) => {
    const [otherStatus, ...otherFigures] = after.nodes[nodeId] ?? ["", Number.NaN];
    return (
      status === otherStatus &&
      figures.every((figure, at) => {
        const other = otherFigures[at] ?? Number.NaN;
        return (
          Math.abs(figure - other) <= SAME_FIGURE * Math.max(1, Math.abs(figure), Math.abs(other))
        );
      })
    );
  });

const read = (file: string): Solve[] => JSON.parse(readFileSync(file, "utf8")) as Solve[];

const [command, firstFile, secondFile] = process.argv.slice(2);

if (command === "dump" && firstFile !== undefined) {
  const solves = dump();
  writeFileSync(firstFile, JSON.stringify(solves));
  const unsettled = solves.filter(({ outcome }) => outcome !== "converged");
  const designs = new Set(solves.map(({ design }) => design));
  console.log(
    `${String(solves.length)} solves of ${String(designs.size)} designs, in ${String(solves.reduce((sum, { rounds }) => sum + rounds, 0))} rounds.`,
  );
  console.log(`${String(unsettled.length)} solves do not settle.\n`);
  console.log(byDesign(unsettled).join("\n"));
} else if (command === "compare" && firstFile !== undefined && secondFile !== undefined) {
  const keyOf = ({ design, trafficFactor }: Solve): string => `${design} ${String(trafficFactor)}`;
  const afterByKey = new Map(read(secondFile).map((after) => [keyOf(after), after]));
  const pairs = read(firstFile).flatMap((before) => {
    const after = afterByKey.get(keyOf(before));
    return after === undefined ? [] : [{ before, after }];
  });
  const settled = (solve: Solve): boolean => solve.outcome === "converged";
  const moved = pairs.filter(
    ({ before, after }) => before.outcome !== after.outcome || !isSame(before, after),
  );
  const part = (title: string, isIn: (before: Solve, after: Solve) => boolean): void => {
    const solves = moved.filter(({ before, after }) => isIn(before, after));
    console.log(`\n${title}: ${String(solves.length)}\n`);
    console.log(byDesign(solves.map(({ before }) => before)).join("\n"));
  };

  console.log(`${String(moved.length)} of ${String(pairs.length)} solves differ.`);
  part(
    "Settled before and after, with other figures",
    (before, after) => settled(before) && settled(after),
  );
  part("Not settled before, settled after", (before, after) => !settled(before) && settled(after));
  part("Settled before, not settled after", (before, after) => settled(before) && !settled(after));
  part("Not settled before or after", (before, after) => !settled(before) && !settled(after));
} else {
  console.log("one-edit-sweep.ts dump <file> | compare <before> <after>");
}
