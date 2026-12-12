// Each starter, with one fleet edited, at 96 traffic levels: every scaled fleet in the answer
// against the replicas its offered load asks the scaler for. A settled solve with a fleet above
// that is on a floor. Nothing asserts.
//
//   pnpm exec tsx .claude/skills/changing-the-solver/scripts/one-edit-fleets.ts <file>
//
// Run it on both sides of a change and compare the counts. The edits are the replica edits of
// `docs/evidence/testbeds/model-trust/one-edit-sweep.ts`.
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { resolveCapacity } from "kzkt/simulation/solver";
import { getScaledReplicas } from "kzkt/simulation/solver/node";
import { solve } from "kzkt/simulation/solver/solve";
import { writeFileSync } from "node:fs";

import type { Design } from "kzkt/design/design";

interface FleetEdit {
  name: string;
  design: Design;
}

interface FleetSolve {
  design: string;
  trafficFactor: number;
  outcome: string;
  rounds: number;
  /** For each scaled node: the replicas in the answer, then the replicas its load asks for. */
  fleets: Record<string, readonly [answered: number, asked: number]>;
}

const TRAFFIC_LEVELS = Array.from({ length: 96 }, (_, index) => 0.25 + index * 0.25);
const MORE_REPLICAS = [2, 4, 8, 16];

const buildFleetEdits = (starter: Design): FleetEdit[] => {
  const withNode = (next: Design["nodes"][number]): Design => ({
    ...starter,
    nodes: starter.nodes.map((node) => (node.id === next.id ? next : node)),
  });

  return [
    { name: "as shipped", design: starter },
    ...starter.nodes
      .filter((node) => node.componentId !== "client")
      .flatMap((node): FleetEdit[] => {
        const { autoscale: _removed, ...fixed } = node;
        return [
          ...MORE_REPLICAS.map((times) => ({
            name: `${node.id} ×${String(times)}`,
            design: withNode({ ...node, replicas: node.replicas * times }),
          })),
          ...(node.replicas > 1
            ? [
                {
                  name: `${node.id} ÷2`,
                  design: withNode({ ...node, replicas: Math.floor(node.replicas / 2) }),
                },
              ]
            : []),
          ...(node.autoscale
            ? [1, ...MORE_REPLICAS].map((times) => ({
                name: `${node.id} ×${String(times)}, no scaler`,
                design: withNode({ ...fixed, replicas: node.replicas * times }),
              }))
            : []),
        ];
      }),
  ];
};

const [outputFile] = process.argv.slice(2);
if (outputFile === undefined) throw new Error("usage: one-edit-fleets.ts <file>");

const components = buildComponentRegistry();
const solves: FleetSolve[] = [...buildScenarioRegistry()].flatMap(([scenarioId, scenario]) =>
  buildFleetEdits(buildScenarioStarterDesign(scenario)).flatMap(({ name, design }) =>
    TRAFFIC_LEVELS.map((trafficFactor) => {
      const result = solve(
        { design, workload: scenario.workload, registryVersion: "probe", trafficFactor },
        { components },
      );
      const scaledNodes = design.nodes.filter((node) => node.autoscale !== undefined);
      const fleets = Object.fromEntries(
        scaledNodes.map((node) => {
          const component = components.get(node.componentId);
          const answer = result.nodes[node.id];
          const askedReplicas =
            component === undefined
              ? node.replicas
              : getScaledReplicas(node, resolveCapacity(node, component), answer?.offeredRps ?? 0);
          return [node.id, [answer?.replicas ?? 0, askedReplicas] as const];
        }),
      );
      return {
        design: `${scenarioId}, ${name}`,
        trafficFactor,
        outcome: result.status,
        rounds: result.iterations,
        fleets,
      };
    }),
  ),
);
writeFileSync(outputFile, JSON.stringify(solves));

const onFloor = solves.filter(
  (each) =>
    each.outcome === "converged" &&
    Object.values(each.fleets).some(([answered, asked]) => answered > asked),
);
console.log(
  `${String(solves.length)} solves. ${String(onFloor.length)} settled solves have a fleet above what its load asks for.`,
);
