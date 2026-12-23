import { applyCommand } from "kzkt/design/commands";
import { describe, expect, it } from "vitest";

import type { Design, NodeInstance } from "kzkt/design/design";

/**
 * The figures that production shows at a node (A59). An import writes them,
 * and a user types them from a dashboard, so one command sets the three.
 */

const api = (extra: Partial<NodeInstance> = {}): NodeInstance => ({
  id: "api",
  componentId: "app-server",
  replicas: 2,
  ...extra,
});

const design = (node: NodeInstance = api()): Design => ({
  title: "Checkout",
  nodes: [{ id: "client", componentId: "client", replicas: 1 }, node],
  edges: [
    { id: "entry", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
  ],
});

const nodeOf = (changed: Design): NodeInstance | undefined =>
  changed.nodes.find((node) => node.id === "api");

describe("setObserved", () => {
  it("writes the figures on the node", () => {
    const result = applyCommand(design(), {
      op: "setObserved",
      nodeId: "api",
      observed: { rps: 8.75, latencyP50Ms: 12.5, latencyP99Ms: 95.9 },
    });

    expect(nodeOf(result.design)?.observed).toEqual({
      rps: 8.75,
      latencyP50Ms: 12.5,
      latencyP99Ms: 95.9,
    });
  });

  it("replaces the set, so a figure that the command leaves out goes", () => {
    const before = design(api({ observed: { rps: 8.75, latencyP50Ms: 12.5, latencyP99Ms: 95.9 } }));
    const result = applyCommand(before, {
      op: "setObserved",
      nodeId: "api",
      observed: { rps: 8.75, latencyP99Ms: 95.9 },
    });

    expect(nodeOf(result.design)?.observed).toEqual({ rps: 8.75, latencyP99Ms: 95.9 });
  });

  it("removes the key when no figure is left, so the node stays sparse", () => {
    const before = design(api({ observed: { rps: 8.75 } }));
    const result = applyCommand(before, { op: "setObserved", nodeId: "api", observed: {} });

    expect(nodeOf(result.design)).not.toHaveProperty("observed");
  });

  it("changes no setting, no source and no edge", () => {
    const before = design(
      api({
        params: { serviceTimeP50Ms: 4 },
        provenance: { serviceTimeP50Ms: { source: "measured" } },
      }),
    );
    const result = applyCommand(before, {
      op: "setObserved",
      nodeId: "api",
      observed: { latencyP50Ms: 12.5 },
    });

    expect(nodeOf(result.design)).toEqual({ ...nodeOf(before), observed: { latencyP50Ms: 12.5 } });
    expect(result.design.edges).toBe(before.edges);
  });

  it("undoes to the figures that the node had", () => {
    const before = design(api({ observed: { rps: 8.75 } }));
    const changed = applyCommand(before, {
      op: "setObserved",
      nodeId: "api",
      observed: { rps: 9, latencyP50Ms: 12.5 },
    });

    expect(changed.inverse).toEqual({ op: "setObserved", nodeId: "api", observed: { rps: 8.75 } });
    expect(applyCommand(changed.design, changed.inverse).design).toEqual(before);
  });

  it("undoes to a node with no figures", () => {
    const before = design();
    const changed = applyCommand(before, {
      op: "setObserved",
      nodeId: "api",
      observed: { rps: 9 },
    });

    expect(changed.inverse).toEqual({ op: "setObserved", nodeId: "api", observed: {} });
    expect(applyCommand(changed.design, changed.inverse).design).toEqual(before);
  });

  it("marks only the node as changed", () => {
    const { dirty } = applyCommand(design(), {
      op: "setObserved",
      nodeId: "api",
      observed: { rps: 9 },
    });

    expect([...dirty.nodes]).toEqual(["api"]);
    expect(dirty.edges.size).toBe(0);
  });

  it("refuses a node that the design does not have", () => {
    expect(() =>
      applyCommand(design(), { op: "setObserved", nodeId: "missing", observed: { rps: 9 } }),
    ).toThrow(/missing/);
  });
});
