import type { CanvasScene } from "@/app/scenes";

/**
 * A store behind a cache. With the cache it gets 15% of 8,000 reads a second. With the cache empty
 * it gets them all, which is more than it can take.
 */
export const COLD_CACHE_WORKLOAD = {
  rps: 8000,
  requestClasses: [
    {
      id: "reads",
      label: "Reads",
      entryNodeId: "client",
      kind: "read" as const,
      traffic: { share: 1 },
    },
  ],
};

export const COLD_CACHE_DESIGN = {
  title: "One cache",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "cache", componentId: "cache", replicas: 3 },
    { id: "db", componentId: "sql-store", replicas: 1 },
  ],
  edges: [
    {
      id: "client-cache",
      from: { nodeId: "client" },
      to: { nodeId: "cache" },
      mode: "sync" as const,
      fanout: 1,
    },
    {
      id: "cache-db",
      from: { nodeId: "cache" },
      to: { nodeId: "db" },
      mode: "sync" as const,
      fanout: 1,
    },
  ],
};

export const COLD_CACHE_SCENE: CanvasScene = {
  name: "design",
  design: { id: "design-id", design: COLD_CACHE_DESIGN, workload: COLD_CACHE_WORKLOAD },
};

export const COLD_CACHE_RULE = "datastore.too-small-without-its-cache";
