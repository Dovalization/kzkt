import { SCENARIO_ENTRY_NODE_ID } from "kzkt/scenario/scenario";
import { buildDefaultWorkload, type WorkloadInput } from "kzkt/simulation/workload";
import { z } from "zod";

import type { Design } from "./design";
import type { Scenario } from "kzkt/scenario/scenario";

export { SCENARIO_ENTRY_NODE_ID };

/**
 * A new design, seeded with a single `client` node.
 *
 * `client` is the id declared inside `registry/components/client.yaml`
 * — the id, not the filename, and the two differ. A wrong one here reads as a
 * node with no capacity rather than as an error, which is what
 * `assertDesignIntegrity` (`integrity.ts`) exists to catch.
 *
 * `idFactory` is a parameter rather than a `crypto.randomUUID()` call in here,
 * because invariant 1 forbids unseeded randomness in this context.
 */
export function buildSeedDesign(idFactory: () => string, title = "Untitled design"): Design {
  return {
    title,
    nodes: [
      {
        id: idFactory(),
        componentId: "client",
        replicas: 1,
        // `params` stays absent rather than `{}`: absence means "use the
        // registry default", and `{}` is the first step toward a dense design.
      },
    ],
    edges: [],
  };
}

/**
 * The lone entry node, for a scenario that states a problem and no system. Its
 * id is FIXED where `buildSeedDesign`'s is minted, because a `Scenario`'s
 * `workload.requestClasses[].source` is written ahead of any design answering it.
 */
const buildLoneEntryNode = (): Design["nodes"] => [
  { id: SCENARIO_ENTRY_NODE_ID, componentId: "client", replicas: 1 },
];

export function buildScenarioStarterDesign(scenario: Scenario): Design {
  return { ...buildStarterDesign(scenario), scenarioId: scenario.id };
}

/**
 * A scenario's starter as a plain design: no `scenarioId`, so nothing grades it
 * and its findings are not withheld.
 */
export function buildStarterDesign(scenario: Scenario): Design {
  const { starter } = scenario;

  return {
    title: scenario.title,
    nodes: starter ? starter.nodes : buildLoneEntryNode(),
    edges: starter?.edges ?? [],
    ...(starter?.groups ? { groups: starter.groups } : {}),
    ...(starter?.layout ? { layout: starter.layout } : {}),
    ...(starter?.routes ? { routes: starter.routes } : {}),
  };
}

export const NewDesign = z.object({
  title: z.string().trim().min(1).max(120),
  // No `.finite()`: Zod 4's `z.number()` already rejects NaN and Infinity, so
  // it would be a constraint that never fires. The ceiling is not doing that
  // job either -- it is there for the large FINITE number a bare `z.number()`
  // happily takes, which is the one a fat finger actually produces.
  rps: z.number().min(1).max(10_000_000),
});
export type NewDesign = z.infer<typeof NewDesign>;

export interface DesignAndWorkload {
  design: Design;
  workload: WorkloadInput;
}

/**
 * The document AND the workload a new design starts as.
 *
 * Both, because a design stored with a null workload is not a complete row: the
 * canvas would synthesise the same one on open, and only one of those two is
 * something another client can read back.
 */
export const buildNewDesignFrom = (
  request: NewDesign,
  idFactory: () => string,
): DesignAndWorkload => {
  const design = buildSeedDesign(idFactory, request.title.trim());

  return {
    design,
    workload: { ...buildDefaultWorkload(design.nodes[0]?.id ?? ""), rps: request.rps },
  };
};
