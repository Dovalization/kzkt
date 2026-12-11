import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { createProjector } from "@/board/projection";
import { buildRenderableNodes } from "@/render/graph-layer";

import type { Design, NodeInstance } from "kzkt/design/design";

/**
 * The meter on a card reads `nominalRps`. A rate a node states for itself has
 * to reach it, or the meter names the registry's figure beside a fill that the
 * node's own figure drew.
 */

const projector = createProjector({ focusX: 0, focusY: 0, zoom: 1 }, { width: 800, height: 600 });

const designOf = (node: NodeInstance): Design => ({
  schema: "sdc/design@1",
  title: "Capacity",
  nodes: [node],
  edges: [],
  layout: { [node.id]: { x: 0, y: 0 } },
});

const nominalRpsOf = (node: NodeInstance): number | undefined =>
  buildRenderableNodes(designOf(node), COMPONENT_REGISTRY, projector)[0]?.nominalRps;

describe("the nominal capacity of a renderable node", () => {
  it("gives the registry's rate across the replicas when the node states none", () => {
    expect(nominalRpsOf({ id: "api", component: "compute.app_server", replicas: 2 })).toBe(6000);
  });

  it("gives the rate that the node states for itself", () => {
    const stated = {
      id: "api",
      component: "compute.app_server",
      replicas: 2,
      params: { rpsPerReplica: 500 },
    };

    expect(nominalRpsOf(stated)).toBe(1000);
  });

  it("gives no rate to a component that takes its rate from its concurrency", () => {
    expect(nominalRpsOf({ id: "socket", component: "compute.realtime", replicas: 2 })).toBe(0);
  });

  it("gives no rate to a client", () => {
    expect(nominalRpsOf({ id: "client", component: "traffic.client", replicas: 1 })).toBe(0);
  });
});
