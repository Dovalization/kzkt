import { type Scenario, type Scene } from "./schema";

/**
 * A new scene, seeded with a single `client` node.
 *
 * The seeding is schema-implied rather than a UI convenience, for two reasons
 * that both make an empty scene invalid rather than merely awkward: contextual
 * insertion cannot place the first node, since there is no port to drag from;
 * and `TrafficClass.source` must name a node, so a scene with none cannot carry
 * a workload at all.
 *
 * `traffic.client` is the id declared inside `registry/components/client.yaml`
 * — the id, not the filename, and the two differ. It is referenced by string
 * because that is how scenes name components: the registry resolves it at solve
 * time, and a scene that embedded the definition would freeze today's defaults
 * into every document ever saved.
 *
 * That indirection is also why a wrong id here reads as a node with no capacity
 * rather than as an error. `assertSceneIntegrity` is what catches it; see
 * `scene-integrity.ts`.
 *
 * `idFactory` is a parameter, not a call to `crypto.randomUUID()` in here —
 * invariant 1 forbids unseeded randomness anywhere in `engine/`. Every other
 * id in the app is minted by its caller (`board.tsx`, `viewport-controls.ts`);
 * this is the one factory function, so it takes the same mint as an argument
 * instead of being the one exception.
 */
export function createSeedScene(idFactory: () => string, title = "Untitled design"): Scene {
  return {
    schema: "sdc/scene@1",
    id: idFactory(),
    title,
    nodes: [
      {
        id: idFactory(),
        component: "traffic.client",
        replicas: 1,
        // `params` stays absent, not `{}`. Sparse is the storage contract:
        // absence means "use the registry default", so writing an empty object
        // would be the first step toward a dense scene.
      },
    ],
    edges: [],
  };
}

/**
 * The id every scenario-seeded scene's entry node carries.
 *
 * `createSeedScene`'s node id is minted by `idFactory` — different every
 * time, because an ordinary new design has no document naming it in advance.
 * A `Scenario`'s `workload.classes[].source` is written once, ahead of any
 * scene that will ever answer it, so it needs a fixed target instead of a
 * random one. Every scenario in the corpus writes `source: client` on that
 * assumption; this constant is where that assumption is kept true rather than
 * repeated as a string literal in each one.
 */
export const SCENARIO_ENTRY_NODE_ID = "client";

/**
 * A new scene seeded from a `Scenario` rather than from nothing.
 *
 * Deliberately not `createSeedScene` with an extra argument: the two mint the
 * entry node's id from opposite sources — random here would be wrong for the
 * same reason fixed would be wrong there — and a shared function hiding that
 * behind a parameter reads as one case of the other rather than as the two
 * different guarantees they are.
 *
 * Only `scene.id` still comes from `idFactory`. Invariant 1 forbids unseeded
 * randomness in `engine/`, and a scene's own id has no fixed convention to
 * fall back on the way the entry node's does.
 */
export function createScenarioSeedScene(idFactory: () => string, scenario: Scenario): Scene {
  return {
    schema: "sdc/scene@1",
    id: idFactory(),
    title: scenario.title,
    nodes: [{ id: SCENARIO_ENTRY_NODE_ID, component: "traffic.client", replicas: 1 }],
    edges: [],
    scenarioId: scenario.id,
  };
}
