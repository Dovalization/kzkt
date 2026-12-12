import { summariseAssumed } from "kzkt/design/import-result";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";

const ASSUMED = { source: "assumed" } as const;

const design: Design = {
  title: "Imported design",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    {
      id: "checkout",
      componentId: "app-server",
      replicas: 2,
      provenance: { componentId: ASSUMED, replicas: { source: "derived" } },
    },
    {
      id: "cart",
      componentId: "app-server",
      replicas: 1,
      provenance: { componentId: ASSUMED },
    },
    { id: "kafka", componentId: "event-stream", replicas: 1, provenance: { replicas: ASSUMED } },
  ],
  edges: [
    {
      id: "call",
      from: { nodeId: "checkout" },
      to: { nodeId: "cart" },
      mode: "sync",
      fanout: 1,
      provenance: { mode: ASSUMED },
    },
    {
      id: "publish",
      from: { nodeId: "checkout" },
      to: { nodeId: "kafka" },
      mode: "async",
      fanout: 1,
      provenance: { from: ASSUMED, to: ASSUMED },
    },
    {
      id: "entry",
      from: { nodeId: "client" },
      to: { nodeId: "checkout" },
      mode: "sync",
      fanout: 1,
    },
  ],
};

describe("summariseAssumed", () => {
  it("counts each kind of guess that an import wrote on a design", () => {
    expect(summariseAssumed(design)).toEqual({
      componentCount: 2,
      modeCount: 1,
      directionCount: 1,
      entryNodeIds: [],
    });
  });

  it("names the node where the import chose to let the client enter", () => {
    const guessedEntry: Design = {
      ...design,
      edges: design.edges.map((edge) =>
        edge.id === "entry" ? { ...edge, provenance: { to: ASSUMED } } : edge,
      ),
    };

    expect(summariseAssumed(guessedEntry)).toMatchObject({
      directionCount: 1,
      entryNodeIds: ["checkout"],
    });
  });

  it("gives the rate when the import chose it, and not when a user did", () => {
    const segments = [
      { id: "default", label: "User traffic", entryNodeId: "client", traffic: { share: 1 } },
    ];

    expect(
      summariseAssumed(design, { rps: 200, requestClasses: segments, provenance: { rps: ASSUMED } })
        .rps,
    ).toBe(200);
    expect(summariseAssumed(design, { rps: 200, requestClasses: segments })).not.toHaveProperty(
      "rps",
    );
  });

  it("is empty for a design that an import did not make", () => {
    const stated: Design = {
      ...design,
      nodes: design.nodes.map(({ provenance, ...node }) => node),
      edges: design.edges.map(({ provenance, ...edge }) => edge),
    };

    expect(summariseAssumed(stated)).toEqual({
      componentCount: 0,
      modeCount: 0,
      directionCount: 0,
      entryNodeIds: [],
    });
  });
});
