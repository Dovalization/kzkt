import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { ARROW_REACH, connectArrows } from "@/board/connect-arrows";
import { NODE_FOOTPRINT } from "@/board/node-geometry";
import { pickAt } from "@/board/picking";
import { createProjector, DEFAULT_CAMERA } from "@/board/projection";

import type { Design } from "kzkt/design/design";

/**
 * The four directions a card offers to grow in.
 *
 * Two things are worth pinning and neither is visible from the code. Which way
 * an arrow reaches, because world +y is UP and this codebase has got that wrong
 * more than once. And whether a blocked direction stays quiet, which is the
 * whole of what keeps four pluses from being noise on a busy board.
 */

const REGISTRY = loadComponentRegistry();
const projector = createProjector(DEFAULT_CAMERA, { width: 1200, height: 800 });

const design = (layout: Record<string, { x: number; y: number }>): Design => ({
  schema: "sdc/design@1",
  title: "Arrows",
  nodes: Object.keys(layout).map((id) => ({
    id,
    component: "compute.app_server",
    replicas: 1,
  })),
  edges: [],
  layout,
});

const alone = design({ api: { x: 0, y: 0 } });

const sideOf = (arrows: ReturnType<typeof connectArrows>, side: string) =>
  arrows.find((arrow) => arrow.side === side);

describe("the directions a card offers", () => {
  it("offers all four when nothing is in the way", () => {
    expect(
      connectArrows(alone, "api")
        .map(({ side }) => side)
        .sort(),
    ).toEqual(["bottom", "left", "right", "top"]);
  });

  it("reaches UP for the top arrow, because world +y is up", () => {
    // The axis this codebase keeps getting wrong. `projection.ts` maps world y
    // to `centerY - …`, so the side called "top" is the one with the GREATER y
    // — and an arrow that reached the other way would put every node it made
    // below the card it grew from while pointing above it.
    const arrows = connectArrows(alone, "api");

    expect(sideOf(arrows, "top")?.lands.y).toBeGreaterThan(0);
    expect(sideOf(arrows, "bottom")?.lands.y).toBeLessThan(0);
    expect(sideOf(arrows, "right")?.lands.x).toBeGreaterThan(0);
    expect(sideOf(arrows, "left")?.lands.x).toBeLessThan(0);
  });

  it("clears a whole footprint on BOTH axes, so a card never blocks its own arrows", () => {
    /*
     * Two halves meet at exactly one footprint, so anything greater is a gap.
     *
     * This is what lets `connectArrows` test every card including the one the
     * arrows belong to, with no exception for itself. Shrink either reach below
     * a footprint and a card sits on its own landing spot — every arrow
     * disappears, and nothing else in the suite would notice.
     */
    const arrows = connectArrows(alone, "api");

    expect(sideOf(arrows, "right")?.lands.x).toBeGreaterThan(NODE_FOOTPRINT.width);
    expect(sideOf(arrows, "top")?.lands.y).toBeGreaterThan(NODE_FOOTPRINT.height);
  });

  it("draws the plus outside the card it belongs to", () => {
    // On the card it would be a port, which is a different affordance and a
    // different gesture. Outside is what keeps the two apart.
    const at = sideOf(connectArrows(alone, "api"), "right")?.at;

    expect(at?.x).toBeGreaterThan(NODE_FOOTPRINT.width / 2);
  });

  it("says nothing about a node the design does not have", () => {
    expect(connectArrows(alone, "ghost")).toEqual([]);
  });
});

describe("a direction with something already in it", () => {
  it("offers nothing where the new node would land on another", () => {
    const lands = sideOf(connectArrows(alone, "api"), "right")?.lands;
    if (!lands) throw new Error("the fixture offered no right-hand direction");

    const blocked = design({ api: { x: 0, y: 0 }, db: lands });

    expect(connectArrows(blocked, "api").map(({ side }) => side)).not.toContain("right");
  });

  it("keeps the other three, rather than going quiet altogether", () => {
    const lands = sideOf(connectArrows(alone, "api"), "right")?.lands;
    if (!lands) throw new Error("the fixture offered no right-hand direction");

    const blocked = design({ api: { x: 0, y: 0 }, db: lands });

    expect(
      connectArrows(blocked, "api")
        .map(({ side }) => side)
        .sort(),
    ).toEqual(["bottom", "left", "top"]);
  });

  it("counts a PARTIAL overlap as blocked, not merely a direct hit", () => {
    // The footprint, not the centre. A card half a width over still gets sat
    // on, and an arrow that fired anyway would stack two cards by a margin
    // small enough to look deliberate.
    const lands = sideOf(connectArrows(alone, "api"), "right")?.lands;
    if (!lands) throw new Error("the fixture offered no right-hand direction");

    const grazed = design({
      api: { x: 0, y: 0 },
      db: { x: lands.x + NODE_FOOTPRINT.width / 2, y: lands.y },
    });

    expect(connectArrows(grazed, "api").map(({ side }) => side)).not.toContain("right");
  });

  it("does not count the card the arrows belong to", () => {
    // No exception for itself — the reach is what keeps it clear. See the gap
    // assertion above, which is the half that would break first.
    expect(connectArrows(alone, "api")).toHaveLength(4);
  });
});

describe("the arrows the pointer can reach", () => {
  const showing = { growing: "api" };

  it("hits the plus the eye is looking at", () => {
    const arrow = sideOf(connectArrows(alone, "api"), "right");
    if (!arrow) throw new Error("the fixture offered no right-hand direction");

    expect(pickAt(alone, REGISTRY, projector, projector.project(arrow.at), showing)).toMatchObject({
      kind: "connectArrow",
      nodeId: "api",
      side: "right",
    });
  });

  it("offers nothing while no card is growing, because nothing is drawn", () => {
    const arrow = sideOf(connectArrows(alone, "api"), "right");
    if (!arrow) throw new Error("the fixture offered no right-hand direction");

    expect(pickAt(alone, REGISTRY, projector, projector.project(arrow.at), {})).not.toMatchObject({
      kind: "connectArrow",
    });
  });

  it("does not reach halfway to the card it would create", () => {
    // A reach wide enough to swallow the gap would take the pointer from the
    // empty board a marquee starts on.
    const arrow = sideOf(connectArrows(alone, "api"), "right");
    if (!arrow) throw new Error("the fixture offered no right-hand direction");

    const wellPast = projector.project({ x: arrow.at.x + ARROW_REACH * 3, y: arrow.at.y });

    expect(pickAt(alone, REGISTRY, projector, wellPast, showing)).not.toMatchObject({
      kind: "connectArrow",
    });
  });
});
