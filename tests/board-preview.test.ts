import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { toDetailTier } from "@/board/detail-tier";
import { resolveEdgeAttachments } from "@/board/edge-attachments";
import {
  findLandingUnder,
  getPreviewPath,
  PENDING_TARGET,
  withPendingEnd,
} from "@/board/edge-preview";
import {
  buildCandidatePortPoints,
  buildCandidatePorts,
  collectChosenPorts,
  findCandidateNodeAt,
} from "@/board/edge-slots";
import { GRID_STEP } from "@/board/grid";
import { resolvePositions } from "@/board/layout";
import { getFooterDrop } from "@/board/node-frame";
import { CREST_RISE, getCardBounds } from "@/board/node-geometry";
import {
  buildBoardShowing,
  findNearestCandidatePort,
  getCandidateHitRadius,
  pickAt,
} from "@/board/picking";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";

import type { EndpointLookup } from "@/board/edge-attachments";
import type { Design } from "kzkt/design/design";

/**
 * What the dragged line points at, and what letting go of it does.
 *
 * **These are one question and they were answered twice.** `board.tsx` walked
 * the nodes with `buildCandidatePorts`; `releaseNewEdge` called `pickAt`, which
 * while an edge is in the air offers `buildCandidatePortPoints` instead — a different set,
 * so a different catchment. On a four-card fixture they disagreed at 345 of the
 * 510 sampled positions where either had an answer: 235 where the line snapped
 * to an anchor and the release found nothing, 110 the other way round.
 *
 * Never on WHICH card, which is the only reason it was survivable rather than
 * obviously broken — the line never pointed at one node and landed on another.
 *
 * `findLandingUnder` calls `pickAt` now, so agreement is by construction and this
 * fixes it there. It is a grid rather than a handful of points because the defect
 * was a difference in REACH: any single position either lands in the gap or
 * does not, and picking one by hand is picking the answer.
 */

const REGISTRY = buildComponentRegistry();
const projector = buildProjector(DEFAULT_CAMERA, { width: 1400, height: 900 });

/**
 * Four cards close together, each already carrying edges.
 *
 * Both halves matter. Close, so two cards' reveal areas overlap; already wired,
 * so `buildCandidatePortPoints` (one per existing edge on a side, plus one for the new
 * one) genuinely differs from `buildCandidatePorts` (one per side).
 */
const design: Design = {
  title: "Preview",
  nodes: [
    { id: "a", componentId: "app-server", replicas: 1 },
    { id: "b", componentId: "app-server", replicas: 1 },
    { id: "c", componentId: "sql-store", replicas: 1 },
    { id: "d", componentId: "sql-store", replicas: 1 },
  ],
  edges: [
    { id: "e1", from: { nodeId: "a" }, to: { nodeId: "c" }, mode: "sync", fanout: 1 },
    { id: "e2", from: { nodeId: "a" }, to: { nodeId: "d" }, mode: "sync", fanout: 1 },
    { id: "e3", from: { nodeId: "b" }, to: { nodeId: "c" }, mode: "sync", fanout: 1 },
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
  const candidateNodeId = findCandidateNodeAt(
    resolvePositions(design),
    world,
    projector,
    undefined,
  );

  return pickAt(design, REGISTRY, projector, projector.project(world), {
    isHoldingSomething: true,
    ...(candidateNodeId === undefined ? {} : { candidateNodeId }),
  });
};

const target = (world: { x: number; y: number }): string | undefined => {
  const hit = hitAt(world);

  return hit?.kind === "port" ? `${hit.nodeId}:${hit.side}` : undefined;
};

/** The resolution `board.tsx` used to do for itself, kept here as the witness. */
const byAnchorsOnly = (world: { x: number; y: number }): string | undefined => {
  const positions = resolvePositions(design);
  const lookup: EndpointLookup = (id) => {
    const position = positions.get(id);
    return position ? { position, component: REGISTRY.get("app-server") } : undefined;
  };
  const hitRadius = getCandidateHitRadius(projector, world);

  return design.nodes.reduce<string | undefined>((found, node) => {
    if (found) return found;

    const side = findNearestCandidatePort(
      buildCandidatePorts(lookup, node.id),
      world,
      hitRadius,
    )?.side;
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
     * A card's anchors sit on its outline, so the test is containment in the footprint rather
     * than strictly inside it. A top anchor rides the crest, so the footprint reaches the crest's
     * rise above the card.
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

      const box = getCardBounds(at);
      const onEdge = 0.5;
      expect(hit.at.x).toBeGreaterThanOrEqual(box.minX - onEdge);
      expect(hit.at.x).toBeLessThanOrEqual(box.maxX + onEdge);
      expect(hit.at.y).toBeGreaterThanOrEqual(box.minY - onEdge);
      expect(hit.at.y).toBeLessThanOrEqual(box.maxY + CREST_RISE + onEdge);
    });
  });

  it("differs from the anchors-only walk it replaced, which is why it replaced it", () => {
    /*
     * The witness for the change. If this ever stops differing, the two sets have
     * converged and `findLandingUnder` doing its own walk would have been harmless —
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
    title: "Aim",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 1 },
      { id: "queue", componentId: "queue", replicas: 1 },
    ],
    edges: [
      { id: "e1", from: { nodeId: "client" }, to: { nodeId: "queue" }, mode: "sync", fanout: 1 },
    ],
    layout: { client: { x: -600, y: 0 }, api: { x: -600, y: -300 }, queue: { x: 0, y: 0 } },
  };

  const lookupIn = (document: Design): EndpointLookup => {
    const positions = resolvePositions(document);
    return (id) => {
      const position = positions.get(id);
      const node = document.nodes.find((each) => each.id === id);
      return position && node ? { position, component: REGISTRY.get(node.componentId) } : undefined;
    };
  };

  const landed = {
    edgeId: undefined,
    end: "to" as const,
    pinnedEnd: { node: "api", port: "calls" },
    onto: { node: "queue", side: "left" as const },
  };

  /**
   * `api` is where the pending edge comes from, and a port is chosen by where the edge is
   * GOING — so the preview needs it. Without it the extra dot asks for the middle, which
   * is the neutral ask a card offering its sides gets.
   */
  const leftSlots = (document: Design) =>
    buildCandidatePortPoints(lookupIn(document), "queue")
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
    const provisional = withPendingEnd(receiving, REGISTRY, landed);
    const arriving = [...resolveEdgeAttachments(provisional, lookupIn(provisional)).values()]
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
    expect(leftSlots(withPendingEnd(receiving, REGISTRY, landed))).toHaveLength(5);
  });

  it("routes the preview to every dot the release resolves", () => {
    /*
     * The preview's own resolver, called rather than reimplemented.
     *
     * `findLandingUnder` passed a showing naming no candidate node, and once one card
     * decides — `BoardShowing.candidateNodeId` — a showing that names none offers
     * no dots on ANY card. So it resolved a card's face on every dot the board
     * drew, `getPreviewPath` never ran, and no drag anywhere showed an attached
     * line for seven commits. The test below could not see it: it builds its own
     * showing and hands over the candidate the caller was not handing over.
     */
    const positions = resolvePositions(receiving);

    buildCandidatePortPoints(lookupIn(receiving), "queue").forEach((dot) => {
      const held = findCandidateNodeAt(positions, dot.point, projector, undefined);

      expect(
        findLandingUnder(dot.point, receiving, REGISTRY, projector, held, new Set()),
      ).toMatchObject({
        node: "queue",
        side: dot.side,
      });
    });
  });

  it("resolves no dot at all while no card is offering its ports", () => {
    // The witness for the one above, and the state the board was actually in:
    // the dots are drawn, and not one of them resolves to a port.
    buildCandidatePortPoints(lookupIn(receiving), "queue").forEach((dot) => {
      expect(
        findLandingUnder(dot.point, receiving, REGISTRY, projector, undefined, new Set())?.side,
      ).toBeUndefined();
    });
  });

  it("resolves a card's face to the card, and leaves the side to the board", () => {
    /*
     * The release connects on any hit that names a node, and only a dot names a side.
     * This answered nothing over a face, so the preview drew the line to the pointer and
     * the release attached it at the port the board chose: the line jumped on let-go.
     */
    const positions = resolvePositions(receiving);
    const centre = positions.get("queue");
    if (!centre) throw new Error("the fixture has no queue");
    const held = findCandidateNodeAt(positions, centre, projector, undefined);

    expect(findLandingUnder(centre, receiving, REGISTRY, projector, held, new Set())).toEqual({
      node: "queue",
    });
  });

  it("resolves a drop on every dot it draws to that dot, side and all", () => {
    /*
     * The contract the release reads. `releaseEdgeEnd` resolved the dropped side
     * with a second walk over the four side MIDPOINTS, and on a side already
     * carrying an edge the dots sit a grid step either side of the midpoint,
     * outside its hit radius — the witness is the next test. It reads the hit now,
     * so the hit on a drawn dot has to BE that dot.
     */
    const dots = buildCandidatePortPoints(lookupIn(receiving), "queue");
    // Four sides of five ports each, in use or not.
    expect(dots).toHaveLength(20);

    dots.forEach((dot) => {
      const hit = pickAt(receiving, REGISTRY, projector, projector.project(dot.point), {
        isHoldingSomething: true,
        candidateNodeId: "queue",
      });

      expect(hit).toMatchObject({
        kind: "port",
        nodeId: "queue",
        side: dot.side,
        at: dot.point,
      });
    });
  });

  it("offers those dots through the showing the board actually assembles", () => {
    /*
     * The test above builds a showing by hand and so could not see the defect this one
     * exists for: `buildBoardShowing` carried `candidateNodeId` on its `shape` return and
     * DROPPED it on the return every other tier takes. `pickInNode` offers a card's ports
     * only to the card named there, so no card anywhere offered one — while the renderer,
     * which reads the store straight, went on drawing them. The user let go on a dot,
     * the release resolved the card's face, and the router chose the side.
     *
     * Assembled the way `viewport-controls` assembles it, therefore, rather than written
     * out: what the pointer is told has to be what the board decided.
     */
    const showing = buildBoardShowing(
      {
        nodes: new Set<string>(),
        edges: new Set<string>(),
        isHoldingSomething: true,
        candidateNodeId: "queue",
      },
      undefined,
      {},
      new Map(),
      new Set(),
      new Map(),
      "detail",
    );

    expect(showing.candidateNodeId).toBe("queue");

    buildCandidatePortPoints(lookupIn(receiving), "queue").forEach((dot) => {
      expect(
        pickAt(receiving, REGISTRY, projector, projector.project(dot.point), showing),
      ).toMatchObject({ kind: "port", nodeId: "queue", side: dot.side, slot: dot.slot });
    });
  });

  it("offers a dot the anchors-only walk cannot reach", () => {
    const lookup = lookupIn(receiving);
    const missed = buildCandidatePortPoints(lookup, "queue")
      .filter(({ side }) => side === "left")
      .filter(
        ({ point }) =>
          findNearestCandidatePort(
            buildCandidatePorts(lookup, "queue"),
            point,
            getCandidateHitRadius(projector, point),
          ) === undefined,
      );

    /*
     * **Both dots were out of reach until 2026-09-09**, when a side carrying one edge
     * drew two at ±12 against a hit radius of 11. A side draws its whole row now, so four of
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
    title: "Source",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "lb", componentId: "traffic.load_balancer", replicas: 1 },
      { id: "cdn", componentId: "cdn", replicas: 1 },
    ],
    edges: [
      { id: "e1", from: { nodeId: "client" }, to: { nodeId: "lb" }, mode: "sync", fanout: 1 },
      { id: "e2", from: { nodeId: "client" }, to: { nodeId: "cdn" }, mode: "sync", fanout: 1 },
    ],
    layout: { client: { x: 0, y: 0 }, lb: { x: 500, y: 120 }, cdn: { x: 500, y: -120 } },
  };

  const dragging = withPendingEnd(pulling, REGISTRY, {
    edgeId: undefined,
    end: "to",
    pinnedEnd: { node: "client", port: "calls" },
  });

  /** The lookup the renderer uses, which answers for the loose end's place. */
  const standing: EndpointLookup = (id) => {
    if (id === PENDING_TARGET) return { position: { x: 400, y: 0 }, component: undefined };

    const positions = resolvePositions(pulling);
    const position = positions.get(id);
    const node = pulling.nodes.find((each) => each.id === id);
    return position && node ? { position, component: REGISTRY.get(node.componentId) } : undefined;
  };

  const leaving = (document: Design, lookup: EndpointLookup) =>
    [...resolveEdgeAttachments(document, lookup).values()]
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
    const dots = buildCandidatePortPoints(standing, "client")
      .filter(({ side }) => side === "right")
      .map(({ point }) => point.y);

    const landed = leaving(dragging, standing);

    expect(landed).toHaveLength(3);
    for (const at of landed) expect(dots).toContain(at);
  });

  it("writes no route while the loose end is over open board", () => {
    /*
     * There is no card at the other end yet, so there is nothing to choose a side
     * against: both ends are the router's until the end finds a card, and the release
     * writes the board's picks for both. The source end used to be fixed here at the
     * side the drag started from, which the release never wrote — P2 in
     * `scope-edge-model.md`.
     */
    expect(dragging.routes?.__kzkt_pending__).toBeUndefined();
  });
});

/**
 * Which card holds the ports while the pointer crosses the board.
 *
 * **The hold outranked the card under the hand, and that is what made a drop
 * miss.** `findCandidateNodeAt` keeps whichever card answered last for as long as the
 * pointer stays within `RELEASE_DISTANCE_PX`, which is 108 screen pixels past the card's
 * own box — so a card 220 from its neighbour kept the ports until the pointer was
 * 204 out, most of the way across the card being aimed at. The user hovered a
 * port on the target, saw no dot under the pointer, let go, and `pickAt` resolved a
 * plain node: no side, no slot, and an edge the midpoint rule then put wherever it
 * liked. Reported as "it doesn't land where I hover, they only go straight".
 *
 * Two things fix it and each covers a case the other does not. The card at the
 * gesture's other end never offers at all — the release cannot land there, so its
 * dots were noise wearing the target's clothes — and a card the pointer is ON takes
 * the ports from one merely holding them, which is what a third card in the way
 * needs.
 */
describe("the card offering its ports while a line is in the air", () => {
  /** How far apart the sampled positions are, along a straight drag left to right. */
  const STEP = 4;

  /** The drag, stepped the way `holdCandidateNode` steps it: each answer feeds the next. */
  const dragAcross = (
    cards: ReadonlyMap<string, { x: number; y: number }>,
    gap: number,
    unreachable?: string,
    /** Whichever card was already holding when the drag began. */
    start?: string,
  ): (string | undefined)[] =>
    Array.from({ length: gap / STEP + 1 }, (_, step) => step * STEP).reduce(
      ({ holding, trace }, x) => {
        const next = findCandidateNodeAt(cards, { x, y: 0 }, projector, holding, unreachable);
        return { holding: next, trace: [...trace, next] };
      },
      { holding: start, trace: [] as (string | undefined)[] },
    ).trace;

  // 220 apart is two cards a step of the grid apart, which the corpus starters are full
  // of — and the closest spacing at which the old hold covered the whole approach.
  const GAP = 220;
  const facing = new Map([
    ["source", { x: 0, y: 0 }],
    ["target", { x: GAP, y: 0 }],
  ]);

  it("gives the ports up the moment the pointer reaches the card it is aimed at", () => {
    const box = getCardBounds({ x: GAP, y: 0 });
    const onTheCard = dragAcross(facing, GAP, "source").filter(
      (_, step) => step * STEP >= box.minX,
    );

    expect(onTheCard.length).toBeGreaterThan(0);
    for (const holding of onTheCard) expect(holding).toBe("target");
  });

  it("never offers the card the release cannot land on", () => {
    expect(dragAcross(facing, GAP, "source")).not.toContain("source");
  });

  it("hands the ports over to a card the pointer crosses", () => {
    /*
     * A drag that passes over a card on its way to another. Nothing excludes the
     * middle one — it is a legitimate target right up until the pointer leaves it — so
     * only the second rule can take the ports off it.
     */
    const passing = new Map([
      ["middle", { x: 0, y: 0 }],
      ["far", { x: GAP, y: 0 }],
    ]);
    const box = getCardBounds({ x: GAP, y: 0 });

    const onTheFarCard = dragAcross(passing, GAP, undefined, "middle").filter(
      (_, step) => step * STEP >= box.minX,
    );

    expect(onTheFarCard.length).toBeGreaterThan(0);
    for (const holding of onTheFarCard) expect(holding).toBe("far");
  });

  it("still holds one card across the gap between two", () => {
    // The blink the hold exists to stop. Between two cards far enough apart there is a
    // stretch where neither is near, and the hold is what keeps a card offering there.
    const apart = new Map([
      ["source", { x: 0, y: 0 }],
      ["target", { x: 500, y: 0 }],
    ]);
    const held = dragAcross(apart, 500, "source");

    expect(held.filter((holding) => holding === undefined).length).toBeGreaterThan(0);
    expect(new Set(held.filter((holding) => holding !== undefined))).toEqual(new Set(["target"]));
  });
});

/**
 * A dot another edge fixed is not offered while a line is in the air.
 *
 * A fixed port is the user's, and a drop on it would put two ends in one place. A port the
 * board gave some other edge IS offered — that edge is the board's and moves over. The
 * edge being re-pointed keeps its own fixed port as a target, so an abandoned drag can put the
 * end back where it came from. P9 in `scope-edge-model.md`; ADR-039.
 */
describe("a dot another edge fixed", () => {
  const chosenDesign: Design = {
    title: "Fixed",
    nodes: [
      { id: "a", componentId: "app-server", replicas: 1 },
      { id: "b", componentId: "app-server", replicas: 1 },
      { id: "c", componentId: "app-server", replicas: 1 },
    ],
    edges: [
      { id: "ab", from: { nodeId: "a" }, to: { nodeId: "b" }, mode: "sync", fanout: 1 },
      { id: "cb", from: { nodeId: "c" }, to: { nodeId: "b" }, mode: "sync", fanout: 1 },
    ],
    layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, c: { x: 0, y: -300 } },
    routes: {
      ab: { from: { side: "right" }, to: { side: "left", slot: 1 } },
      cb: { from: { side: "right" }, to: { side: "left" } },
    },
  };
  const lookup: EndpointLookup = (id) => {
    const position = resolvePositions(chosenDesign).get(id);
    return position ? { position, component: REGISTRY.get("app-server") } : undefined;
  };
  const leftDots = (withheld: ReadonlySet<string>) =>
    buildCandidatePortPoints(lookup, "b", undefined, withheld)
      .filter(({ side }) => side === "left")
      .map(({ slot }) => slot);

  it("names the fixed port and no other", () => {
    expect([...collectChosenPorts(chosenDesign, "b")]).toEqual(["left:1"]);
    // The board's own pick for `cb` is not a fixed port.
    expect(collectChosenPorts(chosenDesign, "b").has("left:2")).toBe(false);
  });

  it("is left out of the dots the card offers", () => {
    expect(leftDots(collectChosenPorts(chosenDesign, "b"))).toEqual([0, 2, 3, 4]);
  });

  it("is offered again to the edge that fixed it, so a drag can put its end back", () => {
    expect(leftDots(collectChosenPorts(chosenDesign, "b", "ab"))).toEqual([0, 1, 2, 3, 4]);
  });

  it("cannot be hit through the picker, while the port beside it can", () => {
    const at = (slot: number) =>
      buildCandidatePortPoints(lookup, "b").find((dot) => dot.side === "left" && dot.slot === slot)
        ?.point;
    const hit = (world: { x: number; y: number }, heldEdgeId?: string) =>
      pickAt(chosenDesign, REGISTRY, projector, projector.project(world), {
        isHoldingSomething: true,
        candidateNodeId: "b",
        ...(heldEdgeId === undefined ? {} : { heldEdgeId }),
      });

    const taken = at(1);
    const free = at(2);
    if (!taken || !free) throw new Error("the fixture lost its dots");

    expect(hit(taken)?.kind).not.toBe("port");
    expect(hit(free)).toMatchObject({ kind: "port", nodeId: "b", slot: 2 });
    expect(hit(taken, "ab")).toMatchObject({ kind: "port", nodeId: "b", slot: 1 });
  });
});

describe("a bottom dot on an open footer", () => {
  // `top` sits over `under`, so an edge between them leaves `top` by its bottom side.
  const stacked: Design = {
    title: "Footer",
    nodes: [
      { id: "top", componentId: "app-server", replicas: 1 },
      { id: "under", componentId: "app-server", replicas: 1 },
    ],
    edges: [],
    layout: { top: { x: 0, y: 0 }, under: { x: 0, y: -312 } },
  };
  const open = new Set(["top"]);
  const positions = resolvePositions(stacked);
  const lookup: EndpointLookup = (id) => {
    const position = positions.get(id);
    return position ? { position, component: REGISTRY.get("app-server") } : undefined;
  };

  const placedBottom = buildCandidatePorts(lookup, "top").find((each) => each.side === "bottom");
  if (!placedBottom) throw new Error("the fixture has no bottom port");
  const drawnBottom = { x: placedBottom.point.x, y: placedBottom.point.y - getFooterDrop(1) };

  it("lands the preview where the release lands, on the dot the board draws", () => {
    const preview = findLandingUnder(drawnBottom, stacked, REGISTRY, projector, "top", open);
    const release = pickAt(
      stacked,
      REGISTRY,
      projector,
      projector.project(drawnBottom),
      buildBoardShowing(
        { nodes: new Set(), edges: new Set(), isHoldingSomething: true, candidateNodeId: "top" },
        undefined,
        {},
        new Map(),
        open,
        new Map(),
        toDetailTier(DEFAULT_CAMERA.zoom),
      ),
    );

    expect(release).toMatchObject({ kind: "port", nodeId: "top", side: "bottom" });
    expect(preview).toMatchObject({ node: "top", side: "bottom", point: drawnBottom });
  });

  it("starts a line pulled from it at the dot, and turns where a shut footer turns", () => {
    const pulled = {
      edgeId: undefined,
      end: "to" as const,
      pinnedEnd: { node: "top", port: undefined },
      onto: { node: "under" },
    };

    const drawn = getPreviewPath(stacked, REGISTRY, pulled, open, new Map());
    const shut = getPreviewPath(stacked, REGISTRY, pulled, new Set(), new Map());

    expect(drawn?.[0]).toEqual(drawnBottom);
    expect(shut?.[0]).toEqual(placedBottom.point);
    expect(drawn?.slice(1)).toEqual(shut?.slice(1));
  });
});
