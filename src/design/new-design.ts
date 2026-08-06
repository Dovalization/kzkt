import { SCENARIO_ENTRY_NODE_ID } from "@/scenario/scenario";

import type { Design } from "@/design/design";
import type { Scenario } from "@/scenario/scenario";

export { SCENARIO_ENTRY_NODE_ID };

/**
 * A new design, seeded with a single `client` node.
 *
 * The seeding is schema-implied rather than a UI convenience, for two reasons
 * that both make an empty design invalid rather than merely awkward: contextual
 * insertion cannot place the first node, since there is no port to drag from;
 * and `TrafficSegment.source` must name a node, so a design with none cannot
 * carry a workload at all.
 *
 * `traffic.client` is the id declared inside `registry/components/client.yaml`
 * — the id, not the filename, and the two differ. It is referenced by string
 * because that is how designs name components: the registry resolves it at solve
 * time, and a design that embedded the definition would freeze today's defaults
 * into every document ever saved.
 *
 * That indirection is also why a wrong id here reads as a node with no capacity
 * rather than as an error. `assertDesignIntegrity` is what catches it; see
 * `design-integrity.ts`.
 *
 * `idFactory` is a parameter, not a call to `crypto.randomUUID()` in here —
 * invariant 1 forbids unseeded randomness anywhere in `engine/`. Every other
 * id in the app is minted by its caller (`board.tsx`, `viewport-controls.ts`);
 * this is the one factory function, so it takes the same mint as an argument
 * instead of being the one exception.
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
        // `params` stays absent, not `{}`. Sparse is the storage contract:
        // absence means "use the registry default", so writing an empty object
        // would be the first step toward a dense design.
      },
    ],
    edges: [],
  };
}

/**
 * The lone entry node, for a scenario that states a problem and no system.
 *
 * `createSeedDesign`'s node id is minted by `idFactory` — different every
 * time, because an ordinary new design has no document naming it in advance.
 * A `Scenario`'s `workload.segments[].source` is written once, ahead of any
 * design that will ever answer it, so it needs a fixed target instead of a
 * random one.
 */
const loneEntryNode = (): Design["nodes"] => [
  { id: SCENARIO_ENTRY_NODE_ID, component: "traffic.client", replicas: 1 },
];

/**
 * A new design seeded from a `Scenario` rather than from nothing.
 *
 * Deliberately not `createSeedDesign` with an extra argument: the two mint the
 * entry node's id from opposite sources — random here would be wrong for the
 * same reason fixed would be wrong there — and a shared function hiding that
 * behind a parameter reads as one case of the other rather than as the two
 * different guarantees they are.
 *
 * A scenario may ship a `starter`, and then it is a system that already exists and
 * already misbehaves rather than an empty board — which is the framing this
 * tool wants anyway, since a team debugging what they run is the audience and
 * a blank canvas is the study aid. Without one the board opens on the entry
 * node alone, exactly as before.
 *
 * `layout` rides along when the starter states it, and its absence changes
 * nothing that matters: invariant 5 holds, and unpositioned nodes fall back to
 * a row. A branching starter wants the hints; a chain does not need them.
 *
 * Only `design.id` still comes from `idFactory`. Invariant 1 forbids unseeded
 * randomness in `engine/`, and a design's own id has no fixed convention to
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
