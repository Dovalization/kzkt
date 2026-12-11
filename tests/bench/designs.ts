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
  const client: NodeInstance = { id: "client", component: "traffic.client", replicas: 1 };

  const generated = Array.from({ length: nodeCount }, (_, index) => {
    const id = `n${index.toString()}`;
    const parent = index === 0 ? "client" : `n${Math.floor((index - 1) / 3).toString()}`;

    return {
      node: {
        id,
        component: index % 3 === 0 ? "storage.nosql" : "compute.app_server",
        replicas: 4,
      } satisfies NodeInstance,
      edge: {
        id: `e${index.toString()}`,
        from: { node: parent },
        to: { node: id },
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
    schema: "sdc/design@1",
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
      node.component === "compute.app_server" ? { ...node, params: { concurrency: 16 } } : node,
    ),
  };
};

/** Two segments, because one hides every per-segment cost in the solver. */
export const benchWorkload: WorkloadInput = {
  rps: 5000,
  segments: [
    { id: "reads", label: "Reads", source: "client", kind: "read", rate: { share: 0.7 } },
    { id: "writes", label: "Writes", source: "client", kind: "write", rate: { share: 0.3 } },
  ],
};
