import { describe, expect, it } from "vitest";

import { layeredLayout } from "@/board/auto-layout";
import { drawnNodeExtent } from "@/board/node-frame";

import type { Design, Edge } from "kzkt/design/design";

/**
 * The shape a design with no layout is given.
 *
 * Asserted as RELATIONS — this is left of that, these two share a row, the
 * async branch is below the spine — never as coordinates. The spacings are a
 * look, and pinning them would turn every visual adjustment into a test edit.
 */

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const design = (nodes: string[], edges: Edge[]): Design => ({
  schema: "sdc/design@1",
  title: "layout",
  nodes: nodes.map((id) => ({ id, component: "compute.app_server", replicas: 1 })),
  edges,
});

const laid = (nodes: string[], edges: Edge[]) => {
  const { layout: positions, routes } = layeredLayout(design(nodes, edges));
  return {
    routes,
    x: (id: string) => positions[id]?.x ?? 0,
    /**
     * How far DOWN the board a node sits — world `y` negated.
     *
     * The board's axis runs the maths way, so a bigger `y` is higher up the
     * screen. Asserting on the raw value reads inverted at every call site and
     * is the sign error this layout shipped with once already.
     */
    down: (id: string) => -(positions[id]?.y ?? 0),
    ids: Object.keys(positions),
  };
};

describe("columns", () => {
  it("puts a chain in call order, left to right", () => {
    const { x } = laid(["a", "b", "c"], [edge("ab", "a", "b"), edge("bc", "b", "c")]);

    expect(x("a")).toBeLessThan(x("b"));
    expect(x("b")).toBeLessThan(x("c"));
  });

  it("places a node after the longest way to reach it", () => {
    // `d` is called directly by `a` AND through `b` and `c`. At its SHORTEST
    // depth its own inbound edge from `c` would point backwards.
    const { x } = laid(
      ["a", "b", "c", "d"],
      [edge("ab", "a", "b"), edge("bc", "b", "c"), edge("cd", "c", "d"), edge("ad", "a", "d")],
    );

    expect(x("d")).toBeGreaterThan(x("c"));
  });

  it("places every node, cycle included", () => {
    // A retry loop is real in a trace, and a walk that recursed on it would
    // never return.
    const { ids } = laid(["a", "b"], [edge("ab", "a", "b"), edge("ba", "b", "a")]);

    expect(ids.sort()).toEqual(["a", "b"]);
  });
});

describe("the async band", () => {
  const pipeline = () =>
    laid(
      ["client", "api", "store", "queue", "worker"],
      [
        edge("c-a", "client", "api"),
        edge("a-s", "api", "store"),
        edge("a-q", "api", "queue", { mode: "async" }),
        edge("q-w", "queue", "worker"),
      ],
    );

  it("drops what is only reachable through a queue below the spine", () => {
    const { down } = pipeline();

    expect(down("queue")).toBeGreaterThan(down("api"));
    expect(down("worker")).toBeGreaterThan(down("api"));
  });

  it("keeps the request path on one row", () => {
    const { down } = pipeline();

    expect(down("client")).toBe(down("api"));
    expect(down("store")).toBe(down("api"));
  });

  it("keeps an AWAITED async call on the spine", () => {
    /*
     * `awaited` is the whole reason the band is not keyed on `mode`. The caller
     * blocks on this one, the solver puts it on the critical path, and a layout
     * that filed it under "after the answer" would contradict the number the
     * board draws.
     */
    const { down } = laid(
      ["client", "api", "sidecar"],
      [
        edge("c-a", "client", "api"),
        edge("a-s", "api", "sidecar", { mode: "async", awaited: true }),
      ],
    );

    expect(down("sidecar")).toBe(down("api"));
  });

  it("leaves a design with no async edges on one row", () => {
    const { down } = laid(["a", "b", "c"], [edge("ab", "a", "b"), edge("bc", "b", "c")]);

    expect(new Set([down("a"), down("b"), down("c")]).size).toBe(1);
  });
});

describe("properness", () => {
  /*
   * The defect this phase exists for. `a → c` spans two columns with `b` sitting
   * in the one between, both endpoints on the same row — so both stubs are
   * horizontal, the Z degenerates to a straight line, and no router can help:
   * `clearTurns` searches where the middle run sits and no value of it lifts the
   * horizontal legs off the row `b` is on.
   */
  const spanning = () =>
    laid(["a", "b", "c"], [edge("ab", "a", "b"), edge("bc", "b", "c"), edge("ac", "a", "c")]);

  it("gives a long edge waypoints", () => {
    expect(spanning().routes["ac"]?.via ?? []).not.toHaveLength(0);
  });

  it("routes them clear of the node in between", () => {
    const { routes, down } = spanning();
    const corridor = (routes["ac"]?.via ?? []).map((point) => -point.y);

    expect(corridor.length).toBeGreaterThan(0);
    corridor.forEach((at) => {
      expect(at).not.toBe(down("b"));
    });
  });

  it("leaves a proper edge to the router", () => {
    // One column apart, so there is nothing to pass through and nothing to say.
    expect(laid(["a", "b"], [edge("ab", "a", "b")]).routes["ab"]).toBeUndefined();
  });

  it("reserves the bend a slot, which moves the node beside it", () => {
    // The bend is an item in `b`'s column, so `b` is no longer alone in it and
    // no longer sits on the centre line. That displacement IS the reservation.
    const alone = laid(["a", "b", "c"], [edge("ab", "a", "b"), edge("bc", "b", "c")]);
    const shared = spanning();

    expect(alone.down("b")).toBe(alone.down("a"));
    expect(shared.down("b")).not.toBe(shared.down("a"));
  });

  it("runs a long edge on one line, not a staircase", () => {
    /*
     * What Brandes-Köpf bought. A chain of bends is aligned into one block and
     * a block gets one coordinate, so an edge crossing three layers is drawn
     * straight. Packing each column on its own gave every bend its own
     * barycentre and the edge stepped once per column.
     */
    const { routes } = laid(
      ["a", "b", "c", "d"],
      [edge("ab", "a", "b"), edge("bc", "b", "c"), edge("cd", "c", "d"), edge("ad", "a", "d")],
    );
    const corridor = (routes["ad"]?.via ?? []).map((point) => point.y);

    expect(corridor.length).toBeGreaterThan(2);
    expect(new Set(corridor).size).toBe(1);
  });

  it("writes nothing for an edge that runs backwards", () => {
    // A cut cycle leaves an edge pointing at a lower column, with no columns
    // between its ends to pass through.
    const { routes } = laid(["a", "b"], [edge("ab", "a", "b"), edge("ba", "b", "a")]);

    expect(routes["ba"]).toBeUndefined();
  });
});

describe("separation", () => {
  // Derived rather than pinned: what a node reserves is `drawnNodeExtent`, and a test that
  // restates it is a test that has to be edited whenever the card changes rather than one
  // that says what the layout owes.
  const NODE_HEIGHT = drawnNodeExtent().height;
  const GAP = 24;

  it("spaces two nodes by what they draw, plus the gap", () => {
    const { down } = laid(
      ["hub", "one", "two"],
      [edge("h1", "hub", "one"), edge("h2", "hub", "two")],
    );

    expect(down("two") - down("one")).toBe(NODE_HEIGHT + GAP);
  });

  it("spaces a node from a bend by less, because a bend is a line", () => {
    /*
     * The whole reason there is no row-spacing constant. A bend reserves a line
     * and a node reserves a card, so `(h₁ + h₂) / 2 + gap` is one thing between two
     * nodes and half that plus the gap between a node and a bend. One constant
     * cannot be both.
     */
    const { down, routes } = laid(
      ["a", "b", "c"],
      [edge("ab", "a", "b"), edge("bc", "b", "c"), edge("ac", "a", "c")],
    );
    const corridor = (routes["ac"]?.via ?? []).map((point) => -point.y);
    const bend = corridor[Math.floor(corridor.length / 2)] ?? 0;

    expect(Math.abs(bend - down("b"))).toBe(NODE_HEIGHT / 2 + GAP);
  });
});

describe("ordering within a column", () => {
  it("puts each node at the mean row of the nodes that call it", () => {
    /*
     * The crossing this exists to remove. `a → x`, `b → y`, `c → z`, with the
     * targets written in the order z, y, x — document order draws three lines
     * across each other and a barycentre sweep draws three parallel ones.
     */
    const { down } = laid(
      ["a", "b", "c", "z", "y", "x"],
      [edge("ax", "a", "x"), edge("by", "b", "y"), edge("cz", "c", "z")],
    );

    const callers = [down("a"), down("b"), down("c")];
    const targets = [down("x"), down("y"), down("z")];

    expect(targets).toEqual(callers);
  });

  it("keeps document order when nothing connects", () => {
    // No edges, so no barycentre has anything to say and the order a reader
    // wrote is the only order there is.
    const { down } = laid(["a", "b", "c"], []);

    expect(down("a")).toBeLessThan(down("b"));
    expect(down("b")).toBeLessThan(down("c"));
  });

  it("centres a fan on the node that caused it", () => {
    const { down } = laid(
      ["hub", "one", "two", "three"],
      [edge("h1", "hub", "one"), edge("h2", "hub", "two"), edge("h3", "hub", "three")],
    );

    expect(down("hub")).toBe(down("two"));
    expect(down("one")).toBeLessThan(down("hub"));
    expect(down("three")).toBeGreaterThan(down("hub"));
  });
});
