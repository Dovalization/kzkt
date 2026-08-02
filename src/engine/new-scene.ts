import { type Scene } from "./schema";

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
