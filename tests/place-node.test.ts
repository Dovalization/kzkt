import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { GRID_STEP } from "@/board/grid";
import { planPlaceNode, planSpliceNode } from "@/board/interaction/place-node";

import type { PlacementSource } from "@/board/store";
import type { Design, Edge, EdgeSide } from "kzkt/design/design";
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

/** Pulled from the client, unless a test names another source. */
const place = (
  componentId: string,
  from: PlacementSource | undefined,
  at = { x: 96, y: 48 },
  sourceId = "traffic.client",
) =>
  planPlaceNode({
    component: componentNamed(componentId),
    nodeId: "placed",
    edgeId: "wire",
    at,
    from,
    source: from ? componentNamed(sourceId) : undefined,
    sourcePoint: from ? SOURCE_AT : undefined,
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
     * this fixed port from `connectNodes`, so without it here the same gesture fixes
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

  it("drops the fixed side when the placement went the other way", () => {
    /*
     * The side is chosen before the drop point, so the two disagreeing is a
     * change of mind rather than a fixed side. Honouring it there routes the edge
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
    // A queue is written to asynchronously whatever is doing the writing.
    const queue = componentNamed("queue.broker");
    const [, edge] = place("queue.broker", pulledFrom);

    expect(queue.inboundEdgeMode).toBe("async");
    expect(edge).toMatchObject({ edge: { mode: "async" } });
  });

  it("starts async out of a queue or a stream, whatever it places", () => {
    // A69. A worker declares no inbound mode, so the target alone made the
    // consumer's edge sync, and the stream waited on its consumer.
    const [, edge] = place("compute.worker", pulledFrom, undefined, "stream.log");

    expect(edge).toMatchObject({ edge: { mode: "async" } });
  });
});

/**
 * A placement that answers a HELD end rather than a fresh pull.
 *
 * Letting an edge's end go over empty board asks the same question a port drag
 * asks — what should this reach? — and the palette arms the same gesture. What
 * separates them is that this edge already exists, so the placement moves it
 * rather than minting a second one, and everything the edge was declared with
 * survives because nothing rewrites it.
 */
describe("placing for an end lifted off an edge", () => {
  const repointing = (end: "from" | "to"): PlacementSource => ({
    node: "client",
    port: "calls",
    side: "right",
    repoints: { edgeId: "existing", end },
  });

  it("moves the edge it names instead of adding one", () => {
    const commands = place("storage.sql", repointing("to"));

    expect(commands).toHaveLength(2);
    expect(commands.map((command) => command.op)).toEqual(["addNode", "patchEdge"]);
  });

  it("points the held end at the node just placed", () => {
    const [, patch] = place("storage.sql", repointing("to"));

    expect(patch).toMatchObject({ edgeId: "existing", patch: { to: { node: "placed" } } });
  });

  it("arrives by the new component's inbound port when the `to` end is held", () => {
    const inbound = componentNamed("storage.sql").ports.in?.[0]?.key;
    const [, patch] = place("storage.sql", repointing("to"));

    expect(inbound).toBeDefined();
    expect(patch).toMatchObject({ patch: { to: { port: inbound } } });
  });

  it("leaves by the new component's outbound port when the `from` end is held", () => {
    // The other direction, which is the half a fresh pull can never reach: an
    // edge dragged backwards makes the new node the SOURCE, so an inbound key
    // here would name a port the traffic never uses.
    const outbound = componentNamed("compute.app_server").ports.out?.[0]?.key;
    const [, patch] = place("compute.app_server", repointing("from"));

    expect(outbound).toBeDefined();
    expect(patch).toMatchObject({ patch: { from: { node: "placed", port: outbound } } });
  });

  it("fixes no side, because a grabbed handle chose none", () => {
    // `agreesWithPull` reads a side that was DECIDED — pulling right means
    // right. Grabbing an end decides nothing about sides, so a fixed side here would
    // be the router's own guess written into the document as if somebody meant it.
    const commands = place("storage.sql", repointing("to"), { x: 240, y: 0 });

    expect(commands.some((command) => command.op === "setEdgeRoute")).toBe(false);
  });
});

/**
 * A component dropped ON an edge, spliced into it.
 *
 * `A → B` becomes `A → N → B`. The assertions that matter are about which half
 * keeps what: an `Edge` carries mostly the CALLER's policy, and the caller has
 * not changed — while `mode` is decided by the ends, the target or a buffer at
 * the source, so it moves the other way. Getting that backwards would silently
 * reassign a timeout somebody set for a database to a cache.
 */
describe("splicing a component into an edge", () => {
  const original: Edge = {
    id: "api-db",
    from: { node: "api", port: "calls" },
    to: { node: "db", port: "queries" },
    mode: "sync",
    fanout: 3,
    timeoutMs: 500,
    retry: { attempts: 2 },
  };

  const splice = (componentId: string) =>
    planSpliceNode({
      component: componentNamed(componentId),
      nodeId: "placed",
      edgeId: "api-db",
      onwardId: "onward",
      edge: original,
      design: undefined,
      components,
      at: { x: 96, y: 48 },
      step: GRID_STEP,
      through: undefined,
    });

  it("adds the node and makes two hops out of one", () => {
    expect(splice("cache.redis").map((command) => command.op)).toEqual([
      "addNode",
      "patchEdge",
      "addEdge",
    ]);
  });

  it("keeps the original edge as the FIRST hop, id and all", () => {
    const [, patch] = splice("cache.redis");

    expect(patch).toMatchObject({ edgeId: "api-db", patch: { to: { node: "placed" } } });
  });

  it("leaves the caller's policy on the caller's hop", () => {
    // `patchEdge` merges, so anything not named survives — which is the point:
    // the timeout, the attempts and the fan-out are how `api` makes a call, and
    // `api` is still the one making it.
    const [, patch] = splice("cache.redis");
    const named = Object.keys((patch as { patch: Record<string, unknown> }).patch);

    expect(named).not.toContain("timeoutMs");
    expect(named).not.toContain("retry");
    expect(named).not.toContain("fanout");
  });

  it("gives the far hop the mode the target had decided", () => {
    // `mode` is the one field the TARGET owns, and the target is still `db`.
    const [, , onward] = splice("cache.redis");

    expect(onward).toMatchObject({ edge: { to: original.to, mode: "sync", fanout: 1 } });
  });

  it("takes the new component's own inbound mode for the near hop", () => {
    // A queue spliced in makes the call into it async, whoever was calling.
    const queue = componentNamed("queue.broker");
    const [, patch] = splice("queue.broker");

    expect(queue.inboundEdgeMode).toBe("async");
    expect(patch).toMatchObject({ patch: { mode: "async" } });
  });

  it("gives the two hops different modes when the two targets disagree", () => {
    /*
     * The case that tells the rule apart from its opposite. A cache and a store
     * are both sync, so splicing one proves nothing — both halves come out the
     * same whichever field they read. A realtime server is async inbound and is
     * not a buffer, while the store beyond it is sync, so the near hop must be
     * async and the far hop sync, and a version that read one field for both
     * would show it here.
     */
    const [, patch, onward] = splice("compute.realtime");

    expect(patch).toMatchObject({ patch: { mode: "async" } });
    expect(onward).toMatchObject({ edge: { mode: "sync" } });
  });

  it("makes both hops async when a queue is spliced in", () => {
    // A69. The call into the queue is async because the queue says so, and the
    // call out of it is async because a buffer does not wait on its consumer.
    // Until phase 54 the far hop kept the store's sync, so the queue waited on
    // the store.
    const [, patch, onward] = splice("queue.broker");

    expect(patch).toMatchObject({ patch: { mode: "async" } });
    expect(onward).toMatchObject({ edge: { mode: "async" } });
  });

  it("copies no policy onto the hop nobody has configured", () => {
    const [, , onward] = splice("cache.redis");
    const edge = (onward as { edge: Record<string, unknown> }).edge;

    expect(edge.timeoutMs).toBeUndefined();
    expect(edge.retry).toBeUndefined();
  });
});

/**
 * The wire keeps flowing the way it was.
 *
 * A node dropped on a downward run should be entered from the TOP and left from
 * the BOTTOM, because that is what the gesture looked like — the user put a
 * card on a wire. Left to the router both sides are re-picked from where the
 * neighbours now sit, which is correct by its own lights and nothing like what
 * was asked for. It was the first thing anybody noticed after the splice landed.
 */
describe("the sides a splice fixes", () => {
  const original: Edge = {
    id: "api-db",
    from: { node: "api" },
    to: { node: "db" },
    mode: "sync",
    fanout: 1,
  };

  const spliceThrough = (through: { enters: EdgeSide; leaves: EdgeSide } | undefined) =>
    planSpliceNode({
      component: componentNamed("cache.redis"),
      nodeId: "placed",
      edgeId: "api-db",
      onwardId: "onward",
      edge: original,
      design: undefined,
      components,
      at: { x: 96, y: 48 },
      step: GRID_STEP,
      through,
    });

  it("fixes the near hop at the side the line was arriving on", () => {
    const fixed = spliceThrough({ enters: "top", leaves: "bottom" }).find(
      (command) => command.op === "setEdgeRoute" && command.edgeId === "api-db",
    );

    expect(fixed).toMatchObject({ route: { to: { side: "top" } } });
  });

  it("fixes the far hop at the side the line was leaving by", () => {
    const fixed = spliceThrough({ enters: "top", leaves: "bottom" }).find(
      (command) => command.op === "setEdgeRoute" && command.edgeId === "onward",
    );

    expect(fixed).toMatchObject({ route: { from: { side: "bottom" } } });
  });

  it("fixes nothing when the drop point says nothing", () => {
    // Absent leaves both sides to the router, which is right when there is no
    // direction to preserve.
    expect(spliceThrough(undefined).some((command) => command.op === "setEdgeRoute")).toBe(false);
  });
});

/**
 * What the two hops keep of the route the split edge carried.
 *
 * `A`'s end and `B`'s end stay as they were — a fixed port on either is the user's, and
 * neither card moved. The bend does not: it shaped a corridor that ended at `B`, and the
 * near hop ends at `N`. The two ends at `N` are the board's. N3; P6 in
 * `scope-edge-model.md`; ADR-039.
 */
describe("the route a splice keeps", () => {
  const document: Design = {
    schema: "sdc/design@1",
    title: "Split",
    nodes: [
      { id: "api", component: "compute.app_server", replicas: 1 },
      { id: "db", component: "storage.sql", replicas: 1 },
    ],
    edges: [{ id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 }],
    layout: { api: { x: 0, y: 0 }, db: { x: 600, y: 0 } },
    routes: {
      "api-db": {
        from: { side: "right", slot: 1 },
        to: { side: "left", slot: 3 },
        via: [{ x: 300, y: 120 }],
      },
    },
  };
  const edge = document.edges[0];
  if (!edge) throw new Error("the fixture lost its edge");

  const routesAfter = (through: { enters: EdgeSide; leaves: EdgeSide } | undefined) => {
    const commands = planSpliceNode({
      component: componentNamed("cache.redis"),
      nodeId: "placed",
      edgeId: "api-db",
      onwardId: "onward",
      edge,
      design: document,
      components,
      at: { x: 300, y: 0 },
      step: GRID_STEP,
      through,
    });
    const route = (edgeId: string) => {
      const written = commands.find(
        (command) => command.op === "setEdgeRoute" && command.edgeId === edgeId,
      );
      return written?.op === "setEdgeRoute" ? written.route : undefined;
    };

    return { near: route("api-db"), far: route("onward") };
  };

  it("keeps A's fixed port on the near hop and B's fixed port on the far hop", () => {
    const { near, far } = routesAfter({ enters: "left", leaves: "right" });

    expect(near?.from).toEqual({ side: "right", slot: 1 });
    expect(far?.to).toEqual({ side: "left", slot: 3 });
  });

  it("gives the two ends at the new card to the board, at the sides the wire was flowing", () => {
    const { near, far } = routesAfter({ enters: "left", leaves: "right" });

    expect(near?.to).toEqual({ side: "left" });
    expect(far?.from).toEqual({ side: "right" });
  });

  it("drops the bend, whose corridor ended at the far card", () => {
    expect(routesAfter({ enters: "left", leaves: "right" }).near?.via).toBeUndefined();
  });

  it("chooses the sides at the new card from the geometry when the drop point says nothing", () => {
    const { near, far } = routesAfter(undefined);

    expect(near?.to).toEqual({ side: "left" });
    expect(far?.from).toEqual({ side: "right" });
  });
});

describe("the room a splice makes", () => {
  it("moves the two cards apart first, the way any card moves, then routes the hops", () => {
    // Close enough that the new card would sit on both, so both are pushed apart.
    const tight: Design = {
      schema: "sdc/design@1",
      title: "Tight",
      nodes: [
        { id: "api", component: "compute.app_server", replicas: 1 },
        { id: "db", component: "storage.sql", replicas: 1 },
      ],
      edges: [{ id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 }],
      layout: { api: { x: 0, y: 0 }, db: { x: 216, y: 0 } },
      routes: { "api-db": { from: { side: "right" }, to: { side: "left" } } },
    };
    const edge = tight.edges[0];
    if (!edge) throw new Error("the fixture lost its edge");

    const commands = planSpliceNode({
      component: componentNamed("cache.redis"),
      nodeId: "placed",
      edgeId: "api-db",
      onwardId: "onward",
      edge,
      design: tight,
      components,
      at: { x: 108, y: 0 },
      step: GRID_STEP,
      through: undefined,
    });

    expect(commands.slice(0, 2).map((command) => command.op)).toEqual(["move", "move"]);
    expect(
      commands.some((command) => command.op === "setEdgeRoute" && command.edgeId === "onward"),
    ).toBe(true);
  });
});
