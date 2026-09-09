import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { resolveEdgeAnchors } from "@/board/edge-anchors";
import { anchorUnder, designWithPendingEnd, PENDING_TARGET } from "@/board/edge-preview";
import { candidateAnchors, candidateNodeAt, candidateSlots } from "@/board/edge-slots";
import { GRID_STEP } from "@/board/grid";
import { resolvePositions } from "@/board/layout";
import { nodeBounds } from "@/board/node-geometry";
import { candidateReach, nearestCandidate, pickAt } from "@/board/picking";
import { createProjector, DEFAULT_CAMERA } from "@/board/projection";

import type { EndpointLookup } from "@/board/edge-anchors";
import type { Design } from "kzkt/design/design";

/**
 * What the dragged line points at, and what letting go of it does.
 *
 * **These are one question and they were answered twice.** `board.tsx` walked
 * the nodes with `candidateAnchors`; `finishNewEdge` called `pickAt`, which
 * while an edge is in the air offers `candidateSlots` instead — a different set,
 * so a different catchment. On a four-card fixture they disagreed at 345 of the
 * 510 sampled positions where either had an answer: 235 where the line snapped
 * to an anchor and the release found nothing, 110 the other way round.
 *
 * Never on WHICH card, which is the only reason it was survivable rather than
 * obviously broken — the line never pointed at one node and landed on another.
 *
 * `anchorUnder` calls `pickAt` now, so agreement is by construction and this
 * fixes it there. It is a grid rather than a handful of points because the defect
 * was a difference in REACH: any single position either lands in the gap or
 * does not, and picking one by hand is picking the answer.
 */

const REGISTRY = loadComponentRegistry();
const projector = createProjector(DEFAULT_CAMERA, { width: 1400, height: 900 });

/**
 * Four cards close together, each already carrying edges.
 *
 * Both halves matter. Close, so two cards' reveal areas overlap; already wired,
 * so `candidateSlots` (one per existing edge on a side, plus one for the new
 * one) genuinely differs from `candidateAnchors` (one per side).
 */
const design: Design = {
  schema: "sdc/design@1",
  title: "Preview",
  nodes: [
    { id: "a", component: "compute.app_server", replicas: 1 },
    { id: "b", component: "compute.app_server", replicas: 1 },
    { id: "c", component: "storage.sql", replicas: 1 },
    { id: "d", component: "storage.sql", replicas: 1 },
  ],
  edges: [
    { id: "e1", from: { node: "a" }, to: { node: "c" }, mode: "sync", fanout: 1 },
    { id: "e2", from: { node: "a" }, to: { node: "d" }, mode: "sync", fanout: 1 },
    { id: "e3", from: { node: "b" }, to: { node: "c" }, mode: "sync", fanout: 1 },
  ],
  layout: { a: { x: 0, y: 0 }, b: { x: 260, y: 0 }, c: { x: 0, y: -260 }, d: { x: 260, y: -260 } },
};

/**
 * What both the preview and the release resolve a pointer to, as the app does.
 *
 * The candidate node is picked first and handed in, which is the shape
 * `viewport-controls` has: one node offers its ports and `pickAt` is told which.
 */
const hitAt = (world: { x: number; y: number }) => {
  const candidateNode = candidateNodeAt(resolvePositions(design), world, projector, undefined);

  return pickAt(design, REGISTRY, projector, projector.project(world), {
    isHolding: true,
    ...(candidateNode === undefined ? {} : { candidateNode }),
  });
};

const target = (world: { x: number; y: number }): string | undefined => {
  const hit = hitAt(world);

  return hit?.kind === "port" ? `${hit.nodeId}:${hit.anchorSide}` : undefined;
};

/** The resolution `board.tsx` used to do for itself, kept here as the witness. */
const byAnchorsOnly = (world: { x: number; y: number }): string | undefined => {
  const positions = resolvePositions(design);
  const lookup: EndpointLookup = (id) => {
    const position = positions.get(id);
    return position ? { position, component: REGISTRY.get("compute.app_server") } : undefined;
  };
  const reach = candidateReach(projector, world);

  return design.nodes.reduce<string | undefined>((found, node) => {
    if (found) return found;

    const side = nearestCandidate(candidateAnchors(lookup, node.id), world, reach)?.side;
    return side ? `${node.id}:${side}` : undefined;
  }, undefined);
};

/**
 * A sweep over the board, at a grid step.
 *
 * It stepped 60 by 45 until 2026-09-09, which sampled 196 points and happened to pass
 * within reach of where ports sat under the old centred spacing. Ports are on a fixed
 * lattice a grid step apart now, so a sweep on any other step can miss every one of them
 * — which it did, and the two tests below then swept the whole board and found no port at
 * all. A sweep meant to find the ports should step the way the ports do, and start where
 * they do: the origin is a multiple of the step, or the sweep is permanently out of phase
 * with every port on a card whose own centre is on the grid.
 */
const grid = (): { x: number; y: number }[] =>
  Array.from({ length: 34 * 25 }, (_, index) => ({
    x: -288 + (index % 34) * GRID_STEP,
    y: -432 + Math.floor(index / 34) * GRID_STEP,
  }));

describe("the line's target and the drop's target", () => {
  it("puts the anchor it reports on the card it names", () => {
    /*
     * The property the preview actually depends on: the line is drawn TO
     * `hit.at` and the release writes `hit.nodeId`, so a point belonging to some
     * other card would draw a line to one place and wire it to another.
     *
     * A card's anchors sit on its boundary, so the test is containment in the
     * footprint rather than strictly inside it.
     */
    const positions = resolvePositions(design);
    const found = grid()
      .map(hitAt)
      .filter((hit) => hit?.kind === "port");

    expect(found.length).toBeGreaterThan(0);
    found.forEach((hit) => {
      if (hit?.kind !== "port") throw new Error("filtered to ports and got something else");

      const at = positions.get(hit.nodeId);
      if (!at) throw new Error(`the hit named ${hit.nodeId}, which the design does not have`);

      const box = nodeBounds(at);
      const onEdge = 0.5;
      expect(hit.at.x).toBeGreaterThanOrEqual(box.minX - onEdge);
      expect(hit.at.x).toBeLessThanOrEqual(box.maxX + onEdge);
      expect(hit.at.y).toBeGreaterThanOrEqual(box.minY - onEdge);
      expect(hit.at.y).toBeLessThanOrEqual(box.maxY + onEdge);
    });
  });

  it("differs from the anchors-only walk it replaced, which is why it replaced it", () => {
    /*
     * The witness for the change. If this ever stops differing, the two sets have
     * converged and `anchorUnder` doing its own walk would have been harmless —
     * at which point this file is measuring nothing and should say so.
     */
    const disagreements = grid().filter((world) => byAnchorsOnly(world) !== target(world));

    expect(disagreements.length).toBeGreaterThan(0);
  });
});

/**
 * The dots a card offers while a line is in the air, against where that line's
 * edges actually land.
 *
 * Four things have to name the same points: the dots drawn on the card, the edges drawn
 * to it, the pending line's own end, and what the release writes.
 *
 * **The dots are the card's own ports as of 2026-09-09**, every one of them, whatever is
 * attached. They were "one more edge than there are" — which was the arrangement a drop
 * produced while a drop only chose a SIDE, and stopped being it once a drop could name a
 * port. Two of the tests here were about the double-counting that modelling caused, and
 * they go with it: a set that does not depend on the design cannot count anything twice.
 */
describe("the dots on the card being aimed at", () => {
  const receiving: Design = {
    schema: "sdc/design@1",
    title: "Aim",
    nodes: [
      { id: "client", component: "traffic.client", replicas: 1 },
      { id: "api", component: "compute.app_server", replicas: 1 },
      { id: "queue", component: "queue.broker", replicas: 1 },
    ],
    edges: [{ id: "e1", from: { node: "client" }, to: { node: "queue" }, mode: "sync", fanout: 1 }],
    layout: { client: { x: -600, y: 0 }, api: { x: -600, y: -300 }, queue: { x: 0, y: 0 } },
  };

  const lookupIn = (document: Design): EndpointLookup => {
    const positions = resolvePositions(document);
    return (id) => {
      const position = positions.get(id);
      const node = document.nodes.find((each) => each.id === id);
      return position && node ? { position, component: REGISTRY.get(node.component) } : undefined;
    };
  };

  const landed = {
    edgeId: undefined,
    end: "to" as const,
    anchor: { node: "api", port: "calls", side: "right" as const },
    onto: { node: "queue", side: "left" as const },
  };

  /**
   * `api` is where the pending edge comes from, and a port is chosen by where the edge is
   * GOING — so the preview needs it. Without it the extra dot asks for the middle, which
   * is the neutral ask a card offering its sides gets.
   */
  const leftSlots = (document: Design) =>
    candidateSlots(lookupIn(document), "queue")
      .filter(({ side }) => side === "left")
      .map(({ point }) => point.y)
      .sort((one, other) => one - other);

  it("draws a dot at every point the drop could put an edge", () => {
    /*
     * The property that matters, and it survives the change: every port an edge lands on
     * is a dot the card drew. It was an equality — the dots WERE the arrangement the drop
     * produced — and it is containment now, because the card offers ports the drop did
     * not happen to take.
     */
    const provisional = designWithPendingEnd(receiving, landed);
    const arriving = [...resolveEdgeAnchors(provisional, lookupIn(provisional)).values()]
      .filter((attachment) => attachment.toSide === "left")
      .map((attachment) => attachment.to.y);

    expect(arriving).toHaveLength(2);
    for (const at of arriving) expect(leftSlots(receiving)).toContain(at);
  });

  it("offers every port on the side, whatever is attached", () => {
    /*
     * **This asserted "one dot per edge the drop would leave, and no more" until
     * 2026-09-09**, alongside a witness for the double-counting that modelling caused.
     * Both go together: a drop names a port now, so the dots are the card's own row and
     * cannot be counted twice.
     *
     * The count is the same whether the design already holds the pending edge or not,
     * which is what the witness was there to catch and what now cannot happen.
     */
    expect(leftSlots(receiving)).toHaveLength(5);
    expect(leftSlots(designWithPendingEnd(receiving, landed))).toHaveLength(5);
  });

  it("routes the preview to every dot the release resolves", () => {
    /*
     * The preview's own resolver, called rather than reimplemented.
     *
     * `anchorUnder` passed a showing naming no candidate node, and once one card
     * decides — `BoardShowing.candidateNode` — a showing that names none offers
     * no dots on ANY card. So it resolved a card's face on every dot the board
     * drew, `previewRoute` never ran, and no drag anywhere showed an attached
     * line for seven commits. The test below could not see it: it builds its own
     * showing and hands over the candidate the caller was not handing over.
     */
    const positions = resolvePositions(receiving);

    candidateSlots(lookupIn(receiving), "queue").forEach((dot) => {
      const held = candidateNodeAt(positions, dot.point, projector, undefined);

      expect(anchorUnder(dot.point, receiving, REGISTRY, projector, held)).toMatchObject({
        node: "queue",
        side: dot.side,
      });
    });
  });

  it("resolves nothing at all while no card is offering its ports", () => {
    // The witness for the one above, and the state the board was actually in:
    // the dots are drawn, and not one of them can be resolved.
    candidateSlots(lookupIn(receiving), "queue").forEach((dot) => {
      expect(anchorUnder(dot.point, receiving, REGISTRY, projector, undefined)).toBeUndefined();
    });
  });

  it("resolves a drop on every dot it draws to that dot, side and all", () => {
    /*
     * The contract the release reads. `finishEdgeEnd` resolved the dropped side
     * with a second walk over the four side MIDPOINTS, and on a side already
     * carrying an edge the dots sit a grid step either side of the midpoint,
     * outside its reach — the witness is the next test. It reads the hit now,
     * so the hit on a drawn dot has to BE that dot.
     */
    const dots = candidateSlots(lookupIn(receiving), "queue");
    // Four sides of five ports each, in use or not.
    expect(dots).toHaveLength(20);

    dots.forEach((dot) => {
      const hit = pickAt(receiving, REGISTRY, projector, projector.project(dot.point), {
        isHolding: true,
        candidateNode: "queue",
      });

      expect(hit).toMatchObject({
        kind: "port",
        nodeId: "queue",
        anchorSide: dot.side,
        at: dot.point,
      });
    });
  });

  it("offers a dot the anchors-only walk cannot reach", () => {
    const lookup = lookupIn(receiving);
    const missed = candidateSlots(lookup, "queue")
      .filter(({ side }) => side === "left")
      .filter(
        ({ point }) =>
          nearestCandidate(
            candidateAnchors(lookup, "queue"),
            point,
            candidateReach(projector, point),
          ) === undefined,
      );

    /*
     * **Both dots were out of reach until 2026-09-09**, when a side carrying one edge
     * drew two at ±12 against a reach of 11. A side draws its whole row now, so four of
     * the five are out of reach and the one ON the midpoint is not — which is the point
     * rather than a weakening: the anchors-only walk knows one place per side, and every
     * other port is a drop it would resolve to the card's face instead.
     */
    expect(missed).toHaveLength(4);
  });
});

/**
 * The card a drag STARTED from, before it has found anywhere to land.
 *
 * An edge leaving a side re-spaces what stays behind, and until there was a
 * target there was no provisional design to re-space it in — so the source drew
 * its old arrangement while offering the dots of the new one, and the pending
 * line left from a slot none of its neighbours had made room for.
 */
describe("the card a drag started from", () => {
  const pulling: Design = {
    schema: "sdc/design@1",
    title: "Source",
    nodes: [
      { id: "client", component: "traffic.client", replicas: 1 },
      { id: "lb", component: "traffic.load_balancer", replicas: 1 },
      { id: "cdn", component: "cache.cdn", replicas: 1 },
    ],
    edges: [
      { id: "e1", from: { node: "client" }, to: { node: "lb" }, mode: "sync", fanout: 1 },
      { id: "e2", from: { node: "client" }, to: { node: "cdn" }, mode: "sync", fanout: 1 },
    ],
    layout: { client: { x: 0, y: 0 }, lb: { x: 500, y: 120 }, cdn: { x: 500, y: -120 } },
  };

  const dragging = designWithPendingEnd(pulling, {
    edgeId: undefined,
    end: "to",
    anchor: { node: "client", port: "calls", side: "right" },
  });

  /** The lookup the renderer uses, which answers for the loose end's place. */
  const standing: EndpointLookup = (id) => {
    if (id === PENDING_TARGET) return { position: { x: 400, y: 0 }, component: undefined };

    const positions = resolvePositions(pulling);
    const position = positions.get(id);
    const node = pulling.nodes.find((each) => each.id === id);
    return position && node ? { position, component: REGISTRY.get(node.component) } : undefined;
  };

  const leaving = (document: Design, lookup: EndpointLookup) =>
    [...resolveEdgeAnchors(document, lookup).values()]
      .filter((attachment) => attachment.fromSide === "right")
      .map((attachment) => attachment.from.y)
      .sort((one, other) => one - other);

  it("makes room the moment the drag starts, before there is anywhere to land", () => {
    /*
     * The loose end is one more edge on that side whether or not it has found a home,
     * and the two it joins do not move to let it in — which is the whole of the change
     * on 2026-09-09. The ports are a fixed lattice; the arriving edge takes a free one.
     *
     * The coordinates were ±12 becoming ∓24/0/+24 under the centred spacing, where every
     * existing edge slid half a pitch to make room. Both existing ends keep theirs now.
     */
    const before = leaving(pulling, standing);

    expect(before).toEqual([-48, 48]);
    expect(leaving(dragging, standing)).toEqual([-48, 0, 48]);
  });

  it("puts those edges on ports the card actually draws", () => {
    /*
     * An equality until 2026-09-09, when the card drew exactly the arrangement the drop
     * would leave. It draws its whole row of ports now, so what survives is the half that
     * was always the point: an edge never lands anywhere the card did not offer.
     */
    const dots = candidateSlots(standing, "client")
      .filter(({ side }) => side === "right")
      .map(({ point }) => point.y);

    const landed = leaving(dragging, standing);

    expect(landed).toHaveLength(3);
    for (const at of landed) expect(dots).toContain(at);
  });

  it("fixes the anchored side and leaves the loose end's to the router", () => {
    // There is no card at the other end yet, so a fixed side there would pin an edge
    // at a node that does not exist.
    const route = dragging.routes?.__kzkt_pending__;

    expect(route?.from?.side).toBe("right");
    expect(route?.to).toBeUndefined();
  });
});
