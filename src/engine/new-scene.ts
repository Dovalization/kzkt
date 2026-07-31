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
 * — the id, not the filename, which is the mistake this line shipped with. It
 * is referenced by string because that is how scenes name components: the
 * registry resolves it at solve time, and a scene that embedded the definition
 * would freeze today's defaults into every document ever saved.
 *
 * That indirection is exactly why the id went unnoticed. `assertSceneIntegrity`
 * is the check that now resolves it; see `scene-integrity.ts`.
 */
export function createSeedScene(title = "Untitled design"): Scene {
  return {
    schema: "sdc/scene@1",
    id: crypto.randomUUID(),
    title,
    nodes: [
      {
        id: crypto.randomUUID(),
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
