import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { placeNodeCommands } from "@/board/interaction/place-node";

import type { PlacementSource } from "@/board/store";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * What a placement writes.
 *
 * Against the real registry rather than a fixture, because two of the three
 * decisions here read a component definition — the inbound port's key and the
 * archetype's own edge mode — and a fixture is free to declare whatever makes
 * the assertion pass.
 */

const components = loadComponentRegistry();

const componentNamed = (id: string): ComponentDefinition => {
  const component = components.get(id);
  if (!component) throw new Error(`${id} should be in the registry`);
  return component;
};

const pulledFrom: PlacementSource = { node: "client", port: "calls", side: "right" };

const place = (componentId: string, from: PlacementSource | undefined) =>
  placeNodeCommands({
    component: componentNamed(componentId),
    nodeId: "placed",
    edgeId: "wire",
    at: { x: 96, y: 48 },
    from,
  });

describe("placing a carried component", () => {
  it("adds the node where the click was", () => {
    expect(place("net.load_balancer", undefined)).toEqual([
      {
        op: "addNode",
        node: { id: "placed", component: "net.load_balancer", replicas: 1 },
        layout: { x: 96, y: 48 },
      },
    ]);
  });

  it("writes nothing but the node when no edge asked for it", () => {
    // The palette opens on its own as well as off a port, and an insertion
    // with no source has nothing to connect to.
    expect(place("net.load_balancer", undefined)).toHaveLength(1);
  });

  it("connects the edge that asked for it, in the same batch", () => {
    const [, edge] = place("net.load_balancer", pulledFrom);

    expect(edge).toMatchObject({
      op: "addEdge",
      edge: {
        id: "wire",
        from: { node: "client", port: "calls" },
        to: { node: "placed" },
      },
    });
  });

  it("keeps the side the edge was pulled from", () => {
    /*
     * The half that shipped missing. An edge dropped on an EXISTING node gets
     * this pin from `connectNodes`, so without it here the same gesture aims
     * the port when it lands on something and forgets when it creates
     * something — an inconsistency with no reason a user could infer.
     */
    const [, , route] = place("net.load_balancer", pulledFrom);

    expect(route).toEqual({
      op: "setEdgeRoute",
      edgeId: "wire",
      route: { from: { side: "right" } },
    });
  });

  it("enters by the target's own first inbound port", () => {
    const target = componentNamed("storage.sql");
    const inbound = target.ports.in?.[0]?.key;
    const [, edge] = place("storage.sql", pulledFrom);

    expect(inbound).toBeDefined();
    expect(edge).toMatchObject({ edge: { to: { node: "placed", port: inbound } } });
  });

  it("takes the edge's mode from the component being connected to", () => {
    // A queue is written to asynchronously whatever is doing the writing, so
    // the decision belongs to the target rather than to the source.
    const queue = componentNamed("queue.broker");
    const [, edge] = place("queue.broker", pulledFrom);

    expect(queue.inboundEdgeMode).toBe("async");
    expect(edge).toMatchObject({ edge: { mode: "async" } });
  });
});
