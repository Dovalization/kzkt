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

  return {
    schema: "sdc/design@1",
    title: "Generated",
    nodes: [client, ...generated.map((each) => each.node)],
    edges: generated.map((each) => each.edge),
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
