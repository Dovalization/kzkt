import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Designs big enough to time, generated rather than authored.
 *
 * The corpus is the right fixture for everything about MEANING — it is the test
 * corpus and `registry-corpus.test.ts` guards it — and the wrong one for
 * measuring scale, because its largest starter is nine nodes and the question
 * here is what happens at five hundred. A generated shape also lets the size be
 * the only variable, which is what a scaling assertion needs.
 *
 * A three-way tree because it is the shape a real estate has: a front door, a
 * fan-out, and stores at the leaves. Depth grows with the logarithm of the node
 * count, so the fixed point's round count stays realistic rather than
 * degenerating into a chain.
 */
export const tree = (nodeCount: number): Design => {
  const client: NodeInstance = { id: "client", componentId: "client", replicas: 1 };

  const generated = Array.from({ length: nodeCount }, (_, index) => {
    const id = `n${index.toString()}`;
    const parent = index === 0 ? "client" : `n${Math.floor((index - 1) / 3).toString()}`;

    return {
      node: {
        id,
        componentId: index % 3 === 0 ? "nosql-store" : "app-server",
        replicas: 4,
      } satisfies NodeInstance,
      edge: {
        id: `e${index.toString()}`,
        from: { nodeId: parent },
        to: { nodeId: id },
        mode: "sync",
        fanout: 1,
      } satisfies Edge,
    };
  });

  /*
   * A layout, because without one this fixture is not a design anybody has.
   *
   * `resolvePositions` falls back to `getFallbackPosition(index)` for an
   * unpositioned node, which lays them out in declaration order — so a tree edge
   * from node i to node 3i+1 spans most of the board, and every measurement
   * taken on it describes a graph whose connected nodes are as far apart as
   * possible. A real design is hand-placed or auto-laid-out; either way a child
   * sits near its parent.
   *
   * Depth down, breadth across, on the 24-unit grid the board uses.
   */
  const depthOf = (index: number): number => Math.floor(Math.log(2 * index + 3) / Math.log(3));
  const seenAtDepth = new Map<number, number>();
  const layout = Object.fromEntries(
    generated.map(({ node }, index) => {
      const depth = depthOf(index);
      const column = seenAtDepth.get(depth) ?? 0;
      seenAtDepth.set(depth, column + 1);

      return [node.id, { x: column * 240, y: (depth + 1) * 168 }];
    }),
  );

  return {
    title: "Generated",
    nodes: [client, ...generated.map((each) => each.node)],
    edges: generated.map((each) => each.edge),
    layout: { client: { x: 0, y: 0 }, ...layout },
  };
};

/**
 * The same tree with every edge retrying against a timeout — the shape a real
 * design has. Checkout retries on every call; the plain tree above never enters
 * `retriedWaitMs` at all, and that branch is the most expensive thing in the
 * walk, a mixture inversion the bench had never timed until this fixture.
 * scope-solver-performance has what it cost at each step.
 *
 * At 1× the failure rate is only the registry's `baseErrorRate`, which is
 * enough — `isRetried` needs nonzero, not large — so this measures the branch's
 * COST rather than a storm. The round count grows with traffic on a retried
 * design (21 at 2× against 7 here), which is a separate fact and a slower bench.
 */
export const retriedTree = (nodeCount: number): Design => {
  const plain = tree(nodeCount);

  return {
    ...plain,
    edges: plain.edges.map((edge) => ({ ...edge, retry: { attempts: 3 }, timeoutMs: 200 })),
  };
};

/**
 * The same tree with 16 threads on each App Server, where the registry gives
 * 128. The root's calls then wait for a free thread below it, the root's own
 * pool fills, and each round runs the ceiling search, which the plain tree
 * never enters. The App Servers stay healthy: the root caps what reaches them.
 */
export const fullPoolTree = (nodeCount: number): Design => {
  const plain = tree(nodeCount);

  return {
    ...plain,
    nodes: plain.nodes.map((node) =>
      node.componentId === "app-server" ? { ...node, params: { concurrency: 16 } } : node,
    ),
  };
};

/** Two request classes, because one hides every per-request-class cost in the solver. */
export const benchWorkload: WorkloadInput = {
  rps: 5000,
  requestClasses: [
    { id: "reads", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 0.7 } },
    {
      id: "writes",
      label: "Writes",
      entryNodeId: "client",
      kind: "write",
      traffic: { share: 0.3 },
    },
  ],
};

/**
 * `width` nodes in each of `depth` layers, each node calling every node of the
 * layer below, and one back edge from the last layer to the first that 1% of
 * the requests take. Paths through the shared layers double with each layer at
 * a width of two, which is what makes the cost of a walk through a cycle show.
 */
export const layeredWithCycle = (width: number, depth: number): Design => {
  const client: NodeInstance = { id: "client", componentId: "client", replicas: 1 };
  const layerIds = Array.from({ length: depth }, (_, layer) =>
    Array.from({ length: width }, (_, position) => `l${layer.toString()}n${position.toString()}`),
  );
  const firstNodeOfFirstLayer = layerIds[0]?.[0];
  const lastNodeOfLastLayer = layerIds[depth - 1]?.[0];
  if (!firstNodeOfFirstLayer || !lastNodeOfLastLayer) {
    throw new Error(
      `a layered design needs a width and a depth of one or more, got ${width.toString()} × ${depth.toString()}`,
    );
  }

  const callEdge = (from: string, to: string): Edge => ({
    id: `${from}-${to}`,
    from: { nodeId: from },
    to: { nodeId: to },
    mode: "sync",
    fanout: 1,
  });

  const entryEdges = (layerIds[0] ?? []).map((id) => callEdge("client", id));
  const layerEdges = layerIds
    .slice(0, -1)
    .flatMap((layer, layerIndex) =>
      layer.flatMap((from) => (layerIds[layerIndex + 1] ?? []).map((to) => callEdge(from, to))),
    );
  const backEdge: Edge = {
    ...callEdge(lastNodeOfLastLayer, firstNodeOfFirstLayer),
    trafficShare: 0.01,
    timeoutMs: 500,
  };

  return {
    title: "Layered with a cycle",
    nodes: [
      client,
      ...layerIds
        .flat()
        .map((id): NodeInstance => ({ id, componentId: "app-server", replicas: 4 })),
    ],
    edges: [...entryEdges, ...layerEdges, backEdge],
  };
};
