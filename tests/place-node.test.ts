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

/** The source sits at the origin; every placement below is measured from it. */
const SOURCE_AT = { x: 0, y: 0 };

const place = (componentId: string, from: PlacementSource | undefined, at = { x: 96, y: 48 }) =>
  placeNodeCommands({
    component: componentNamed(componentId),
    nodeId: "placed",
    edgeId: "wire",
    at,
    from,
    sourceAt: from ? SOURCE_AT : undefined,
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
    const [, , route] = place("net.load_balancer", pulledFrom, { x: 96, y: 0 });

    expect(route).toEqual({
      op: "setEdgeRoute",
      edgeId: "wire",
      route: { from: { side: "right" } },
    });
  });

  it("drops the pin when the placement went the other way", () => {
    /*
     * The side is chosen before the drop point, so the two disagreeing is a
     * change of mind rather than an aim. Honouring it there routes the edge
     * out past everything on the board and back — which is what a right-hand
     * pull dropped to the left did before this guard.
     */
    expect(place("net.load_balancer", pulledFrom, { x: -96, y: 0 })).toHaveLength(2);
  });

  it("reads the board's own axis, not the screen's", () => {
    // World +y is UP. A pull from the bottom port agrees with a drop BELOW,
    // which is the lower `y`.
    const below = place("net.load_balancer", { ...pulledFrom, side: "bottom" }, { x: 0, y: -96 });
    const above = place("net.load_balancer", { ...pulledFrom, side: "bottom" }, { x: 0, y: 96 });

    expect(below).toHaveLength(3);
    expect(above).toHaveLength(2);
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
