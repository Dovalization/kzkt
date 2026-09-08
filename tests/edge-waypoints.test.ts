import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { documentEdgeAnchors, keptWaypoints } from "@/board/edge-anchors";
import { edgePath, step } from "@/board/edge-geometry";

import type { Side } from "@/board/edge-anchors";
import type { Point } from "@/board/projection";
import type { Design, EdgeRoute } from "kzkt/design/design";

/**
 * Which declared waypoints an edge walks through.
 *
 * The trim has one job: a waypoint BETWEEN a stub's end and its card is dropped,
 * because walking out to it and back draws a reversal. It had that backwards on
 * the two vertical sides — world +y is up, so a `bottom` stub ends at a smaller
 * y than its card — and every route aimed off a top or bottom port lost its
 * whole bend. `edge-bends.test.ts` never noticed because its two cards sit side
 * by side, so every route it draws runs between a right side and a left one.
 */

const SIDES: Side[] = ["top", "right", "bottom", "left"];
const STUB = 24;

/** A stub's far end, and the points one lane ahead of it and halfway back along it. */
const around = (anchor: Point, side: Side) => {
  const end = step(anchor, side, STUB);
  return { end, ahead: step(end, side, STUB), behind: step(end, side, -STUB / 2) };
};

describe("keptWaypoints, on every side", () => {
  // Far enough away, and facing the other way, that no waypoint here is behind it.
  const farRight = { at: { x: 10_000, y: 0 }, side: "left" as const };
  const farLeft = { at: { x: -10_000, y: 0 }, side: "right" as const };

  SIDES.forEach((side) => {
    it(`keeps a waypoint ahead of a ${side} stub it leaves by, and drops one behind it`, () => {
      const { end, ahead, behind } = around({ x: 0, y: 0 }, side);

      expect(keptWaypoints([ahead], end, side, farRight.at, farRight.side)).toEqual([0]);
      expect(keptWaypoints([behind], end, side, farRight.at, farRight.side)).toEqual([]);
    });

    it(`keeps a waypoint ahead of a ${side} stub it arrives by, and drops one behind it`, () => {
      const { end, ahead, behind } = around({ x: 0, y: 0 }, side);

      expect(keptWaypoints([ahead], farLeft.at, farLeft.side, end, side)).toEqual([0]);
      expect(keptWaypoints([behind], farLeft.at, farLeft.side, end, side)).toEqual([]);
    });
  });

  it("answers by index into the DECLARED array, survivors and all", () => {
    const { end, ahead, behind } = around({ x: 0, y: 0 }, "bottom");

    expect(
      keptWaypoints([behind, ahead, behind], end, "bottom", farRight.at, farRight.side),
    ).toEqual([1]);
  });
});

/**
 * The shape the corpus's one authored route takes: out of a bottom port, along
 * the channel between two rows, into a top port. Drawn against the real router,
 * so this is the case a user actually hits rather than the predicate alone.
 */
describe("a route aimed off a vertical port", () => {
  const REGISTRY = loadComponentRegistry();

  const design = (route: EdgeRoute): Design => ({
    schema: "sdc/design@1",
    title: "Bent",
    nodes: [
      { id: "api", component: "compute.app_server", replicas: 1 },
      { id: "db", component: "storage.sql", replicas: 1 },
    ],
    edges: [{ id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 }],
    layout: { api: { x: 0, y: 0 }, db: { x: 576, y: -240 } },
    routes: { "api-db": route },
  });

  const drawn = (route: EdgeRoute): Point[] => {
    const attachment = documentEdgeAnchors(design(route), REGISTRY).get("api-db");
    if (!attachment) throw new Error("the fixture lost its edge");
    return edgePath(attachment.from, attachment.to, attachment);
  };

  it("walks through the bend it was given", () => {
    const corridor = [
      { x: 0, y: -120 },
      { x: 576, y: -120 },
    ];
    const path = drawn({ from: { side: "bottom" }, to: { side: "top" }, via: corridor });

    corridor.forEach((point) => {
      expect(path).toContainEqual(point);
    });
  });

  it("still trims a waypoint tucked between the stub's end and the card", () => {
    // The card's bottom edge is at −72 and the stub ends at −96; a waypoint at −84 is
    // behind the stub, and walking to it would draw the reversal the trim exists for.
    const tucked = { x: 0, y: -84 };
    const path = drawn({ from: { side: "bottom" }, to: { side: "top" }, via: [tucked] });

    expect(path).not.toContainEqual(tucked);
  });
});
