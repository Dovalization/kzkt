import { describe, expect, it } from "vitest";

import { buildLayeredLayout, COLUMN_GAP, ROW_GAP } from "@/board/auto-layout";
import { GRID_STEP, SNAP_STEPS } from "@/board/grid";
import { getLandingSpot } from "@/board/grow-node";
import { drawnNodeBounds, drawnNodeExtent } from "@/board/node-frame";
import { NODE_FOOTPRINT } from "@/board/node-geometry";
import { components } from "@/components/canvas/registry";

import type { Design } from "kzkt/design/design";

/**
 * Where a node grown off one side of a card goes.
 *
 * Two things are worth fixing and neither is visible from the code. Which way
 * a side reaches, because world +y is UP and this codebase has got that wrong
 * more than once. And that a taken direction answers NOTHING rather than a
 * point, since that is what sends the caller back to asking where — a click
 * that quietly stacked two cards would be worse than one that made you place
 * the answer yourself.
 */

const design = (layout: Record<string, { x: number; y: number }>): Design => ({
  schema: "sdc/design@1",
  title: "Growing",
  nodes: Object.keys(layout).map((id) => ({
    id,
    component: "compute.app_server",
    replicas: 1,
  })),
  edges: [],
  layout,
});

const alone = design({ api: { x: 0, y: 0 } });

describe("where a grown node lands", () => {
  it("reaches UP for the top side, because world +y is up", () => {
    // The axis this codebase keeps getting wrong. `projection.ts` maps world y
    // to `centerY - …`, so the side called "top" is the one with the GREATER y
    // — and a side that reached the other way would put every node it made
    // below the card it grew from while the pointer was on the dot above.
    expect(getLandingSpot(alone, components, "api", "top", GRID_STEP)?.y).toBeGreaterThan(0);
    expect(getLandingSpot(alone, components, "api", "bottom", GRID_STEP)?.y).toBeLessThan(0);
    expect(getLandingSpot(alone, components, "api", "right", GRID_STEP)?.x).toBeGreaterThan(0);
    expect(getLandingSpot(alone, components, "api", "left", GRID_STEP)?.x).toBeLessThan(0);
  });

  it("stays on the axis of the side it was asked about", () => {
    expect(getLandingSpot(alone, components, "api", "right", GRID_STEP)?.y).toBe(0);
    expect(getLandingSpot(alone, components, "api", "top", GRID_STEP)?.x).toBe(0);
  });

  it("clears a whole footprint on BOTH axes, so a card never blocks itself", () => {
    /*
     * Two halves meet at exactly one footprint, so anything greater is a gap.
     *
     * This is what lets `getLandingSpot` test every card including the one being
     * grown from, with no exception for itself. Shrink either reach below a
     * footprint and a card sits on its own landing spot — every direction goes
     * quiet, and nothing else in the suite would notice.
     */
    expect(getLandingSpot(alone, components, "api", "right", GRID_STEP)?.x).toBeGreaterThan(
      NODE_FOOTPRINT.width,
    );
    expect(getLandingSpot(alone, components, "api", "top", GRID_STEP)?.y).toBeGreaterThan(
      NODE_FOOTPRINT.height,
    );
  });

  it("says nothing about a node the design does not have", () => {
    expect(getLandingSpot(alone, components, "ghost", "right", GRID_STEP)).toBeUndefined();
  });
});

describe("a direction with something already in it", () => {
  const rightOf = (nodeId: string) => {
    const lands = getLandingSpot(alone, components, nodeId, "right", GRID_STEP);
    if (!lands) throw new Error("the fixture offered no free right-hand spot");
    return lands;
  };

  it("answers nothing where the new node would land on another", () => {
    const blocked = design({ api: { x: 0, y: 0 }, db: rightOf("api") });

    expect(getLandingSpot(blocked, components, "api", "right", GRID_STEP)).toBeUndefined();
  });

  it("leaves the other three answerable, rather than going quiet altogether", () => {
    const blocked = design({ api: { x: 0, y: 0 }, db: rightOf("api") });

    expect(getLandingSpot(blocked, components, "api", "left", GRID_STEP)).toBeDefined();
    expect(getLandingSpot(blocked, components, "api", "top", GRID_STEP)).toBeDefined();
    expect(getLandingSpot(blocked, components, "api", "bottom", GRID_STEP)).toBeDefined();
  });

  it("counts a PARTIAL overlap as blocked, not merely a direct hit", () => {
    // The footprint, not the centre. A card half a width over still gets sat
    // on, and a click that fired anyway would stack two cards by a margin small
    // enough to look deliberate.
    const lands = rightOf("api");
    const grazed = design({
      api: { x: 0, y: 0 },
      db: { x: lands.x + NODE_FOOTPRINT.width / 2, y: lands.y },
    });

    expect(getLandingSpot(grazed, components, "api", "right", GRID_STEP)).toBeUndefined();
  });

  it("does not look for somewhere else to put it", () => {
    // A click named a direction. Landing the node anywhere but the direction
    // named would be the mark lying about what it does — so a blocked side
    // answers nothing and the caller asks where instead.
    const blocked = design({ api: { x: 0, y: 0 }, db: rightOf("api") });

    expect(getLandingSpot(blocked, components, "api", "right", GRID_STEP)).toBeUndefined();
    expect(getLandingSpot(blocked, components, "api", "right", GRID_STEP)).not.toEqual(
      getLandingSpot(blocked, components, "api", "top", GRID_STEP),
    );
  });
});

/**
 * The claim the reach has always made about itself: a board built by clicking is already
 * in the shape an arrange would produce, rather than one an arrange would immediately
 * move.
 *
 * It was true across and false down. `buildLayeredLayout` separates two nodes by what they
 * DRAW plus a gap; this restated it as a CARD plus the same gap, so a grown node sat 55
 * units nearer than an arranged one and their drawn extents overlapped by 31 — the name
 * above one card inside the marks below the other.
 */
describe("landing where an arrange would put it", () => {
  const source = { x: 0, y: 0 };

  it("separates two nodes by what they draw, on both axes", () => {
    const extent = drawnNodeExtent();

    // Rounded UP to the ladder, so the check is a floor rather than an equality.
    expect(getLandingSpot(alone, components, "api", "right", GRID_STEP)?.x).toBeGreaterThanOrEqual(
      extent.width + COLUMN_GAP,
    );
    expect(getLandingSpot(alone, components, "api", "top", GRID_STEP)?.y).toBeGreaterThanOrEqual(
      extent.height + ROW_GAP,
    );
  });

  it("leaves the two DRAWN extents clear of each other", () => {
    // The witness. At a card plus a gap these overlapped by 31 and nothing said so:
    // the cards themselves were clear, and only the name and the marks collided.
    const above = getLandingSpot(alone, components, "api", "top", GRID_STEP);
    if (!above) throw new Error("nothing is in the way, so there is a landing spot");

    expect(drawnNodeBounds(above).minY).toBeGreaterThan(drawnNodeBounds(source).maxY);
  });

  it("is the layout's own pitch, asked of the layout rather than restated", () => {
    // The claim in the describe's name, checked against the thing it names. A fan
    // of two puts one column pitch across and one row pitch down; the reach has to
    // be those two numbers at every step, or the two have drifted again.
    const fan: Design = {
      schema: "sdc/design@1",
      title: "Fan",
      nodes: ["hub", "one", "two"].map((id) => ({
        id,
        component: "compute.app_server",
        replicas: 1,
      })),
      edges: ["one", "two"].map((id) => ({
        id: `hub-${id}`,
        from: { node: "hub" },
        to: { node: id },
        mode: "sync",
        fanout: 1,
      })),
    };

    SNAP_STEPS.forEach((step) => {
      const { layout } = buildLayeredLayout(fan, { step });
      const across = (layout["one"]?.x ?? 0) - (layout["hub"]?.x ?? 0);
      const down = Math.abs((layout["one"]?.y ?? 0) - (layout["two"]?.y ?? 0));

      expect(getLandingSpot(alone, components, "api", "right", step)?.x).toBe(across);
      expect(getLandingSpot(alone, components, "api", "top", step)?.y).toBe(down);
    });
  });

  it("lands on the grid, at every step on the ladder", () => {
    // Nothing on this path snaps — a drop carries the pointer's own position and this one
    // is computed, so the reach has to be a lattice value itself or every grown node is
    // off the grid until something drags it back on.
    SNAP_STEPS.forEach((step) => {
      const above = getLandingSpot(alone, components, "api", "top", step);
      const right = getLandingSpot(alone, components, "api", "right", step);
      if (!above || !right) throw new Error("nothing is in the way, so both have a spot");

      expect(above.y % step).toBe(0);
      expect(right.x % step).toBe(0);
    });
  });
});

describe("a fixed edge is an occupant", () => {
  /*
   * The case this rule exists for, off the board.
   *
   * `a → b` is fixed through a corridor 360 below the row, so the line leaves
   * `a`'s bottom port and descends past exactly where a card grown off that
   * same port would land. Both rules did what they say and the result was a
   * line under a card nobody drew through.
   */
  const fixed: Design = {
    ...design({ a: { x: 0, y: 0 }, b: { x: 576, y: 0 } }),
    edges: [{ id: "a-b", from: { node: "a" }, to: { node: "b" }, mode: "sync", fanout: 1 }],
    routes: {
      "a-b": {
        from: { side: "bottom" },
        to: { side: "bottom" },
        via: [
          { x: 0, y: -360 },
          { x: 576, y: -360 },
        ],
      },
    },
  };

  it("refuses a direction whose card would sit on the drawn line", () => {
    expect(getLandingSpot(fixed, components, "a", "bottom", GRID_STEP)).toBeUndefined();
  });

  it("takes the run that REACHES a waypoint, not just the waypoint", () => {
    // The card lands at y −240 and the nearest declared waypoint is at −360, so
    // a test of the declared points alone refuses nothing here — and refuses
    // nothing anywhere in the corpus, because a waypoint sits in the gap
    // between two rows by construction.
    const via = fixed.routes?.["a-b"]?.via ?? [];
    const landed = { x: 0, y: -240 };
    expect(via.some((point) => Math.abs(point.y - landed.y) < NODE_FOOTPRINT.height / 2)).toBe(
      false,
    );
  });

  it("lets the same direction through once the fixed side is gone", () => {
    // Only a DECLARED route is an occupant. Drop the routes and the edge is
    // still there, still drawn, and refuses nothing — a corridor the router
    // chose is one it will choose again the moment the board changes.
    const generated: Design = { ...fixed, routes: undefined };
    expect(getLandingSpot(generated, components, "a", "bottom", GRID_STEP)).toEqual({
      x: 0,
      // 264 rather than 240 since the card went to 168: a grow reaches the layout's own
      // gap, and the gap is measured on the drawn extent — 48.2's whole point.
      y: -264,
    });
  });
});
