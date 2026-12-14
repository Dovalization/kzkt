import { SCENARIO_ENTRY_NODE_ID } from "kzkt/scenario/scenario";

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
