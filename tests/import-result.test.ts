import { summariseAssumed } from "kzkt/design/import-result";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";

const ASSUMED = { source: "assumed" } as const;

const design: Design = {
  schema: "sdc/design@1",
  title: "Imported design",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    {
      id: "checkout",
      component: "compute.app_server",
      replicas: 2,
      provenance: { component: ASSUMED, replicas: { source: "derived" } },
    },
    {
      id: "cart",
      component: "compute.app_server",
      replicas: 1,
      provenance: { component: ASSUMED },
    },
    { id: "kafka", component: "stream.log", replicas: 1, provenance: { replicas: ASSUMED } },
  ],
  edges: [
    {
      id: "call",
      from: { node: "checkout" },
      to: { node: "cart" },
      mode: "sync",
      fanout: 1,
      provenance: { mode: ASSUMED },
    },
    {
      id: "publish",
      from: { node: "checkout" },
      to: { node: "kafka" },
      mode: "async",
      fanout: 1,
      provenance: { from: ASSUMED, to: ASSUMED },
    },
    { id: "entry", from: { node: "client" }, to: { node: "checkout" }, mode: "sync", fanout: 1 },
  ],
};

describe("summariseAssumed", () => {
  it("counts each kind of guess that an import wrote on a design", () => {
    expect(summariseAssumed(design)).toEqual({
      components: 2,
      modes: 1,
      directions: 1,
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
      directions: 1,
      entryNodeIds: ["checkout"],
    });
  });

  it("gives the rate when the import chose it, and not when a user did", () => {
    const segments = [
      { id: "default", label: "User traffic", source: "client", rate: { share: 1 } },
    ];

    expect(summariseAssumed(design, { rps: 200, segments, provenance: { rps: ASSUMED } }).rps).toBe(
      200,
    );
    expect(summariseAssumed(design, { rps: 200, segments })).not.toHaveProperty("rps");
  });

  it("is empty for a design that an import did not make", () => {
    const stated: Design = {
      ...design,
      nodes: design.nodes.map(({ provenance, ...node }) => node),
      edges: design.edges.map(({ provenance, ...edge }) => edge),
    };

    expect(summariseAssumed(stated)).toEqual({
      components: 0,
      modes: 0,
      directions: 0,
      entryNodeIds: [],
    });
  });
});
