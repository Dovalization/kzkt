import { SCENARIO_ENTRY_NODE_ID } from "@/scenario/scenario";

import type { Design } from "@/design/design";
import type { Scenario } from "@/scenario/scenario";

export { SCENARIO_ENTRY_NODE_ID };

/**
 * A new design, seeded with a single `client` node.
 *
 * `traffic.client` is the id declared inside `registry/components/client.yaml`
 * — the id, not the filename, and the two differ. A wrong one here reads as a
 * node with no capacity rather than as an error, which is what
 * `assertDesignIntegrity` (`integrity.ts`) exists to catch.
 *
 * `idFactory` is a parameter rather than a `crypto.randomUUID()` call in here,
 * because invariant 1 forbids unseeded randomness in this context.
 */
export function createSeedDesign(idFactory: () => string, title = "Untitled design"): Design {
  return {
    schema: "sdc/design@1",
    id: idFactory(),
    title,
    nodes: [
      {
        id: idFactory(),
        component: "traffic.client",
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
 * id is FIXED where `createSeedDesign`'s is minted, because a `Scenario`'s
 * `workload.segments[].source` is written ahead of any design answering it.
 */
const loneEntryNode = (): Design["nodes"] => [
  { id: SCENARIO_ENTRY_NODE_ID, component: "traffic.client", replicas: 1 },
];

/**
 * A new design seeded from a `Scenario` rather than from nothing. Deliberately
 * a second function rather than `createSeedDesign` with a flag —
 * `docs/MILESTONE-4.md` has why.
 *
 * A scenario may ship a `starter`, and then the board opens on a system that
 * already exists and already misbehaves; without one, on the entry node alone.
 * `layout` rides along when the starter states it, and unpositioned nodes fall
 * back to a row.
 *
 * Only `design.id` comes from `idFactory`, since it has no fixed convention to
 * fall back on the way the entry node's does.
 */
export function createScenarioSeedDesign(idFactory: () => string, scenario: Scenario): Design {
  const { starter } = scenario;

  return {
    schema: "sdc/design@1",
    id: idFactory(),
    title: scenario.title,
    nodes: starter ? starter.nodes : loneEntryNode(),
    edges: starter?.edges ?? [],
    ...(starter?.layout ? { layout: starter.layout } : {}),
    scenarioId: scenario.id,
  };
}
