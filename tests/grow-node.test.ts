import { describe, expect, it } from "vitest";

import { landingSpot } from "@/board/grow-node";
import { NODE_FOOTPRINT } from "@/board/node-geometry";

import type { Design } from "kzkt/design/design";

/**
 * Where a node grown off one side of a card goes.
 *
 * Two things are worth pinning and neither is visible from the code. Which way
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
    expect(landingSpot(alone, "api", "top")?.y).toBeGreaterThan(0);
    expect(landingSpot(alone, "api", "bottom")?.y).toBeLessThan(0);
    expect(landingSpot(alone, "api", "right")?.x).toBeGreaterThan(0);
    expect(landingSpot(alone, "api", "left")?.x).toBeLessThan(0);
  });

  it("stays on the axis of the side it was asked about", () => {
    expect(landingSpot(alone, "api", "right")?.y).toBe(0);
    expect(landingSpot(alone, "api", "top")?.x).toBe(0);
  });

  it("clears a whole footprint on BOTH axes, so a card never blocks itself", () => {
    /*
     * Two halves meet at exactly one footprint, so anything greater is a gap.
     *
     * This is what lets `landingSpot` test every card including the one being
     * grown from, with no exception for itself. Shrink either reach below a
     * footprint and a card sits on its own landing spot — every direction goes
     * quiet, and nothing else in the suite would notice.
     */
    expect(landingSpot(alone, "api", "right")?.x).toBeGreaterThan(NODE_FOOTPRINT.width);
    expect(landingSpot(alone, "api", "top")?.y).toBeGreaterThan(NODE_FOOTPRINT.height);
  });

  it("says nothing about a node the design does not have", () => {
    expect(landingSpot(alone, "ghost", "right")).toBeUndefined();
  });
});

describe("a direction with something already in it", () => {
  const rightOf = (nodeId: string) => {
    const lands = landingSpot(alone, nodeId, "right");
    if (!lands) throw new Error("the fixture offered no free right-hand spot");
    return lands;
  };

  it("answers nothing where the new node would land on another", () => {
    const blocked = design({ api: { x: 0, y: 0 }, db: rightOf("api") });

    expect(landingSpot(blocked, "api", "right")).toBeUndefined();
  });

  it("leaves the other three answerable, rather than going quiet altogether", () => {
    const blocked = design({ api: { x: 0, y: 0 }, db: rightOf("api") });

    expect(landingSpot(blocked, "api", "left")).toBeDefined();
    expect(landingSpot(blocked, "api", "top")).toBeDefined();
    expect(landingSpot(blocked, "api", "bottom")).toBeDefined();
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

    expect(landingSpot(grazed, "api", "right")).toBeUndefined();
  });

  it("does not look for somewhere else to put it", () => {
    // A click named a direction. Landing the node anywhere but the direction
    // named would be the mark lying about what it does — so a blocked side
    // answers nothing and the caller asks where instead.
    const blocked = design({ api: { x: 0, y: 0 }, db: rightOf("api") });

    expect(landingSpot(blocked, "api", "right")).toBeUndefined();
    expect(landingSpot(blocked, "api", "right")).not.toEqual(landingSpot(blocked, "api", "top"));
  });
});
