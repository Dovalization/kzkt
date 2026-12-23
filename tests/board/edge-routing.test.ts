import { describe, expect, it } from "vitest";

import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgePath, ORTHOGONAL_STUB } from "@/board/edge-geometry";
import { buildCandidatePortPoints } from "@/board/edge-slots";
import { GRID_STEP } from "@/board/grid";
import { CARD_SIZE, getCardBounds } from "@/board/node-geometry";

import type { EdgeEndNode } from "@/board/edge-geometry";
import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/** A service, which offers every side in both directions. */
const service = { archetype: "service" } as ComponentDefinition;

const design = (positions: Record<string, Point>): Design => ({
  title: "routing",
  nodes: Object.keys(positions).map((id) => ({
    id,
    componentId: "app-server",
    replicas: 1,
  })),
  edges: [{ id: "a-b", from: { nodeId: "a" }, to: { nodeId: "b" }, mode: "sync", fanout: 1 }],
  layout: Object.fromEntries(
    Object.entries(positions).map(([id, at]) => [id, { x: at.x, y: at.y }]),
  ),
});

const lookupIn =
  (positions: Record<string, Point>) =>
  (nodeId: string): EdgeEndNode | undefined => {
    const position = positions[nodeId];
    return position ? { position, component: service } : undefined;
  };

/** How far into a card the drawn path reaches, in world units. */
const intrusion = (path: readonly Point[], at: Point): number => {
  const box = getCardBounds(at);

  return path.reduce((deepest, point, index) => {
    const previous = path[index - 1];
    if (!previous) return deepest;

    // Sampled rather than solved: a segment clipped by a box is a lot of algebra
    // for a test whose question is only "does it go through the card".
    const samples = Array.from({ length: 41 }, (_, step) => step / 40).map((t) => ({
      x: previous.x + (point.x - previous.x) * t,
      y: previous.y + (point.y - previous.y) * t,
    }));

    return samples.reduce((worst, sample) => {
      const inside =
        sample.x > box.minX && sample.x < box.maxX && sample.y > box.minY && sample.y < box.maxY;

      return inside
        ? Math.max(
            worst,
            Math.min(
              sample.x - box.minX,
              box.maxX - sample.x,
              sample.y - box.minY,
              box.maxY - sample.y,
            ),
          )
        : worst;
    }, deepest);
  }, 0);
};

const pathBetween = (positions: Record<string, Point>): Point[] => {
  const scene = design(positions);
  const attachment = resolveEdgeAttachments(scene, lookupIn(positions)).get("a-b");
  if (!attachment) throw new Error("no attachment");

  return buildEdgePath(attachment.from, attachment.to, attachment);
};

describe("routing around the cards", () => {
  /*
   * The configuration that failed on the board: a card dropped onto the middle
   * of an already-good route. Neither side is wrong, so no fixed side fixes it —
   * only the run BETWEEN the sides can move.
   */
  it("moves the middle run off a card that sits in the way", () => {
    const blocked = { a: { x: 0, y: 0 }, b: { x: 576, y: 480 }, blocker: { x: 288, y: 240 } };

    expect(intrusion(pathBetween(blocked), blocked.blocker)).toBeLessThan(1);
  });

  // And it must not pay for that with a detour when nothing is in the way.
  it("takes the midpoint when the span is clear", () => {
    const clear = { a: { x: 0, y: 0 }, b: { x: 576, y: 480 } };
    const middles = pathBetween(clear)
      .map((point) => point.x)
      .filter((x) => x > 96 && x < 480);

    expect(middles.length).toBeGreaterThan(0);
    middles.forEach((x) => {
      expect(Math.abs(x - 288)).toBeLessThan(CARD_SIZE.width);
    });
  });

  /*
   * The limit, stated rather than discovered later — the shape the one above
   * was originally written at, and which stopped being routable when `getFacingSide`
   * started choosing a vertical pair only for cards that actually sit above one
   * another.
   *
   * A same-axis pair's free coordinate is bounded by the two cards: a candidate
   * outside the gap between them doubles back over an endpoint's own card, which
   * scores worse than the blocker it was avoiding. So the whole search lives in
   * that gap, and here the gap is 96 units wide against a 192-wide blocker
   * sitting in it. Widening the fan does not help and was measured not to.
   *
   * What would is letting the edge take a different SIDE — the escalation
   * scope-layered-layout §10 sizes and does not build.
   */
  it("cannot clear a card filling the whole gap between two near neighbours", () => {
    const tight = { a: { x: 0, y: 0 }, b: { x: 336, y: 480 }, blocker: { x: 168, y: 240 } };

    expect(intrusion(pathBetween(tight), tight.blocker)).toBeGreaterThan(1);
  });

  /*
   * This was the stated LIMIT, and it is now a capability — the assertion
   * survives inverted rather than deleted, because what it fixes is the same
   * fact either way.
   *
   * Two nodes on one axis leave the middle run zero length, so a Z has nothing
   * to search: its free coordinate moves the run and its two LEGS stay on the
   * anchors' own lines, which is where the blocker is. The repair was not a
   * pathfinder but the same Z turned onto the other axis, where the legs are
   * short runs out of each stub and the long one is free.
   * scope-layered-layout §10
   */
  it("routes around a card directly between two aligned nodes", () => {
    const aligned = { a: { x: 0, y: 0 }, b: { x: 0, y: 480 }, blocker: { x: 0, y: 240 } };

    expect(intrusion(pathBetween(aligned), aligned.blocker)).toBe(0);
  });

  it("does not pay for that when the way is clear", () => {
    /*
     * The cross-axis family is listed SECOND, so a tie goes to the shape a
     * user expects. Both families clear this span, and they are told apart by
     * which axis the long run sits on: a Z between two horizontal stubs turns
     * twice on one X, and the cross-axis version turns twice on one Y.
     */
    /*
     * 240 apart rather than 96 as of 2026-09-09. A side offers five ports at a grid step,
     * so its two ends can between them absorb 96 units of offset and meet on one
     * coordinate — at 96 this pair now comes out straight and has no turns to tie-break.
     * The tie-break is still the subject, so the fixture moves past what the ports reach.
     */
    const clear = { a: { x: 0, y: 0 }, b: { x: 600, y: 240 } };
    const path = pathBetween(clear);
    const bends = path.slice(2, -2);

    expect(bends).toHaveLength(2);
    expect(bends[0]?.x).toBe(bends[1]?.x);
  });
});

describe("a side that already emits", () => {
  /*
   * `b` emits upward and is also called from directly above. Both edges take
   * `top`, because the thing that cannot be shared is a PORT and the slots
   * along a side are derived one per edge — so the two never coincide.
   *
   * Enforcing it a side at a time was the wrong grain: the arriving edge was
   * pushed onto a horizontal side and had to travel around the card to reach
   * it, a detour for a constraint that was never about sides.
   */
  const bothWantTop: Record<string, Point> = {
    source: { x: -72, y: 330 },
    b: { x: 0, y: 0 },
    // Stacked over `b` rather than off to the side, which is now what makes a
    // vertical pair — see `getFacingSide`.
    above: { x: 72, y: 330 },
  };

  const design: Design = {
    title: "sides",
    nodes: Object.keys(bothWantTop).map((id) => ({
      id,
      componentId: "app-server",
      replicas: 1,
    })),
    edges: [
      { id: "b-above", from: { nodeId: "b" }, to: { nodeId: "above" }, mode: "sync", fanout: 1 },
      { id: "source-b", from: { nodeId: "source" }, to: { nodeId: "b" }, mode: "sync", fanout: 1 },
    ],
    layout: Object.fromEntries(
      Object.entries(bothWantTop).map(([id, at]) => [id, { x: at.x, y: at.y }]),
    ),
  };

  it("still receives, at a port of its own", () => {
    const attachments = resolveEdgeAttachments(design, lookupIn(bothWantTop));
    const leaving = attachments.get("b-above");
    const arriving = attachments.get("source-b");

    expect(leaving?.fromSide).toBe("top");
    expect(arriving?.toSide).toBe("top");
    expect(arriving?.to.x).not.toBe(leaving?.from.x);
  });
});

describe("the card an edge is arriving at", () => {
  /*
   * A fixed side is the only thing that can put an edge on a side its neighbour does
   * not face, so it is also the only way to ask for this: the source sits
   * directly above and the edge is fixed to the left. The run reaching that
   * side dropped through the whole card before turning back out to the anchor.
   *
   * That is why the two cards an edge JOINS are obstacles like any other. The
   * stubs cannot avoid the card they start on and do not have to: a segment
   * leaving a boundary covers none of the box, so only the run is ever scored.
   */
  const aimedLeft: Record<string, Point> = { source: { x: -72, y: 330 }, target: { x: 0, y: 0 } };

  const design: Design = {
    title: "arriving",
    nodes: Object.keys(aimedLeft).map((id) => ({
      id,
      componentId: "app-server",
      replicas: 1,
    })),
    edges: [
      {
        id: "source-target",
        from: { nodeId: "source" },
        to: { nodeId: "target" },
        mode: "sync",
        fanout: 1,
      },
    ],
    layout: Object.fromEntries(
      Object.entries(aimedLeft).map(([id, at]) => [id, { x: at.x, y: at.y }]),
    ),
    routes: { "source-target": { to: { side: "left" } } },
  };

  it("is not something that edge may cut through to reach its own anchor", () => {
    const arriving = resolveEdgeAttachments(design, lookupIn(aimedLeft)).get("source-target");
    if (!arriving) throw new Error("the edge lost its attachment");

    expect(arriving.toSide).toBe("left");
    expect(
      intrusion(buildEdgePath(arriving.from, arriving.to, arriving), aimedLeft.target as Point),
    ).toBeLessThan(1);
  });
});

describe("two edges over the same ground", () => {
  /*
   * Lane assignment, which `edge-geometry.ts` kept as a later step with its own
   * trigger. The trigger was a nine-node board where two edges dropped into the
   * same empty horizontal lane: card avoidance called both midpoints clear
   * — they ARE clear, of cards — so both took it and drew one line where a
   * user needs two.
   *
   * Two long drops with overlapping spans, so both are Z's whose free
   * coordinate is the same `y` and whose middle runs share ground in `x`. That
   * is the shape a fan-out into a row below always produces.
   */
  const positions: Record<string, Point> = {
    a: { x: 0, y: 0 },
    b: { x: 600, y: 400 },
    c: { x: 0, y: 300 },
    d: { x: 600, y: 700 },
  };

  const drops: Design = {
    ...design(positions),
    edges: [
      { id: "a-b", from: { nodeId: "a" }, to: { nodeId: "b" }, mode: "sync", fanout: 1 },
      { id: "c-d", from: { nodeId: "c" }, to: { nodeId: "d" }, mode: "sync", fanout: 1 },
    ],
  };

  /** The coordinate each edge's middle run sits on — the one free number. */
  const lanes = (document: Design): number[] =>
    [...resolveEdgeAttachments(document, lookupIn(positions)).values()].flatMap((attachment) => {
      const [turn] = attachment?.bends ?? [];
      return turn ? [turn.x] : [];
    });

  it("gives the second edge a lane of its own", () => {
    const [first, second] = lanes(drops);

    expect(first).toBeDefined();
    expect(second).not.toBe(first);
  });

  it("leaves a lone edge on the midpoint it would have taken anyway", () => {
    /*
     * A claim costs a candidate nothing until something is already there, so
     * one edge is routed exactly as it was before lanes existed: a Z with its
     * middle run halfway between the two stubs.
     *
     * Both stubs stand the same distance out of the same-sized card, so they
     * are symmetric about the midpoint of the two positions.
     */
    const alone: Design = { ...drops, edges: [drops.edges[0]] } as Design;
    const halfway = ((positions.a?.x ?? 0) + (positions.b?.x ?? 0)) / 2;

    expect(lanes(alone)[0]).toBe(halfway);
  });
});

describe("where a slot sits on its side", () => {
  /*
   * **A fixed row of ports, and each edge asks for the one nearest the MIDPOINT between
   * its two cards** _(2026-09-09, reversing 2026-09-05)_.
   *
   * The rule here until 2026-09-05 aimed at the midpoint and let an edge attach anywhere,
   * which bought straightness and cost legibility: two edges heading the same way bunched
   * on top of each other. 2026-09-05 replaced it with a fixed pitch about the side's
   * centre, which spaces evenly and re-spaces the WHOLE side whenever the count changes.
   *
   * Measured, that re-spacing is one defect rather than a class: 2,466 of 2,467 shape
   * changes on an unrelated edit were a straight line gaining a jog, because a half-pitch
   * slide breaks the alignment that made it straight. `testbeds/slot-respacing.ts`.
   *
   * This takes both halves. The ports are a fixed lattice a grid step apart, so they hold
   * still when a neighbour arrives and nothing bunches; the ASK is the midpoint, so two
   * ends of one edge agree whenever a straight line is possible. Aiming at the far card
   * instead does not work and the reason is worth keeping: both ends lean toward each
   * other, overshoot, and swap, so the step survives inverted.
   *
   * Measured against the rule it replaces, over the corpus and three generated trees:
   * **19% less drawn line, 3% fewer turns, and 66% fewer of those straight-to-jogged
   * transitions.** `testbeds/slot-quality.ts` has the first two.
   *
   * What it gives up is centring, and that is asserted below rather than hidden.
   */
  const nearlyLevel: Record<string, Point> = { a: { x: 0, y: 24 }, sink: { x: 800, y: 0 } };
  const oneEdge = [
    {
      id: "a-sink",
      from: { nodeId: "a" },
      to: { nodeId: "sink" },
      mode: "sync" as const,
      fanout: 1,
    },
  ];

  it("meets a nearly-level pair on one port, so the line comes out straight", () => {
    /*
     * **This asserted the opposite until 2026-09-09**, under the heading "costs a step
     * when the two cards are not level" — the straightness the 2026-09-05 rule traded
     * away, named rather than hidden.
     *
     * The two cards are 24 apart, so the midpoint is 12, and both ends round that onto
     * their own lattice and land on the same coordinate. Nothing about the ports moved to
     * make this happen: they were always there, and the ask is what changed.
     */
    const lone: Design = { ...design(nearlyLevel), edges: oneEdge };
    const attachment = resolveEdgeAttachments(lone, lookupIn(nearlyLevel)).get("a-sink");
    if (!attachment) throw new Error("no attachment");

    expect(attachment.from.y).toBe(attachment.to.y);
    expect(
      new Set(buildEdgePath(attachment.from, attachment.to, attachment).map((p) => p.y)).size,
    ).toBe(1);
  });

  it("draws a level pair straight, which is what a laid-out row is", () => {
    const level: Record<string, Point> = { a: { x: 0, y: 0 }, sink: { x: 800, y: 0 } };
    const attachment = resolveEdgeAttachments(
      { ...design(level), edges: oneEdge },
      lookupIn(level),
    ).get("a-sink");
    if (!attachment) throw new Error("no attachment");

    expect(
      new Set(buildEdgePath(attachment.from, attachment.to, attachment).map((p) => p.y)).size,
    ).toBe(1);
  });

  it("puts two that want one port a grid step apart, and gives up centring to do it", () => {
    /*
     * **The cost of the reversal, asserted rather than described** _(2026-09-09)_. This
     * read "spreads two on one side symmetrically about its centre" and checked that the
     * pair's average IS the side's centre.
     *
     * Both these edges arrive level with the sink, so both ask for the same port. One
     * gets it and the other takes the next one up — a grid step apart, which is the
     * spacing the whole lattice guarantees, but sitting to one side of the centre rather
     * than mirrored about it.
     *
     * That is the trade in one assertion: even spacing is kept, symmetry is not. The
     * fans on the shipped starters sit up to 60 units off-centre because of it.
     */
    const twoSources: Record<string, Point> = {
      a: { x: 0, y: 0 },
      b: { x: -400, y: 0 },
      sink: { x: 800, y: 0 },
    };
    const crowded: Design = {
      ...design(twoSources),
      edges: [
        ...oneEdge,
        { id: "b-sink", from: { nodeId: "b" }, to: { nodeId: "sink" }, mode: "sync", fanout: 1 },
      ],
    };
    const attachments = resolveEdgeAttachments(crowded, lookupIn(twoSources));
    const first = attachments.get("a-sink")?.to.y ?? 0;
    const second = attachments.get("b-sink")?.to.y ?? 0;

    expect(Math.abs(first - second)).toBe(GRID_STEP);
  });

  /**
   * Two far ends on one row share the sort key along the side's axis, so their
   * order fell to document order — which after a round trip through the file
   * is the spelling of two ids — and the farther line could be drawn across
   * the nearer one's turn: a crossing at the fan. The line to the nearer one
   * turns first, so it takes the slot on the side it is heading for, and the
   * farther line leaves behind it rather than across it.
   */
  const fromY = (attachments: Map<string, { from: Point }>, edgeId: string): number => {
    const attachment = attachments.get(edgeId);
    if (!attachment) throw new Error(`no attachment for ${edgeId}`);
    return attachment.from.y;
  };
  const fromX = (attachments: Map<string, { from: Point }>, edgeId: string): number => {
    const attachment = attachments.get(edgeId);
    if (!attachment) throw new Error(`no attachment for ${edgeId}`);
    return attachment.from.x;
  };
  const wire = (to: string) => ({
    id: `a-${to}`,
    from: { nodeId: "a" },
    to: { nodeId: to },
    mode: "sync" as const,
    fanout: 1,
  });

  it("keeps two lines heading for one row from crossing at the fan", () => {
    const belowRight: Record<string, Point> = {
      a: { x: 0, y: 0 },
      near: { x: 288, y: -240 },
      far: { x: 576, y: -240 },
    };

    // Both document orders, because document order is what used to decide.
    [
      [wire("near"), wire("far")],
      [wire("far"), wire("near")],
    ].forEach((edges) => {
      const attachments = resolveEdgeAttachments(
        { ...design(belowRight), edges },
        lookupIn(belowRight),
      );

      expect(fromY(attachments, "a-near")).toBeLessThan(fromY(attachments, "a-far"));
    });
  });

  it("puts the nearer one high when that row is above", () => {
    const aboveRight: Record<string, Point> = {
      a: { x: 0, y: 0 },
      near: { x: 288, y: 240 },
      far: { x: 576, y: 240 },
    };
    const attachments = resolveEdgeAttachments(
      { ...design(aboveRight), edges: [wire("far"), wire("near")] },
      lookupIn(aboveRight),
    );

    expect(fromY(attachments, "a-near")).toBeGreaterThan(fromY(attachments, "a-far"));
  });

  it("does the same along a horizontal side", () => {
    // Stacked under the card and a little to its left: both leave the bottom,
    // share x, and the nearer takes the left slot.
    const belowLeft: Record<string, Point> = {
      a: { x: 0, y: 0 },
      near: { x: -100, y: -400 },
      far: { x: -100, y: -800 },
    };
    const attachments = resolveEdgeAttachments(
      { ...design(belowLeft), edges: [wire("far"), wire("near")] },
      lookupIn(belowLeft),
    );

    expect(attachments.get("a-near")?.fromSide).toBe("bottom");
    expect(fromX(attachments, "a-near")).toBeLessThan(fromX(attachments, "a-far"));
  });

  it("keeps every slot on the side it belongs to", () => {
    // A far end way off the card must still land ON the card, or the line
    // detaches from the thing it connects.
    const distant: Record<string, Point> = { a: { x: 0, y: 4000 }, sink: { x: 800, y: 0 } };
    const attachment = resolveEdgeAttachments(
      { ...design(distant), edges: oneEdge },
      lookupIn(distant),
    ).get("a-sink");
    const box = getCardBounds({ x: 800, y: 0 });

    expect(attachment?.to.y).toBeGreaterThanOrEqual(box.minY);
    expect(attachment?.to.y).toBeLessThanOrEqual(box.maxY);
  });
});

describe("a fan arriving on one side", () => {
  /*
   * Every edge on a side used to stand one stub off its card, which put every
   * turn on a single line hard against it — three edges into one node made
   * three corners stacked inside twenty-four units, and read as a comb rather
   * than as three separate approaches.
   *
   * Nesting them is what `libavoid` calls nudging. The offset depends on which
   * OTHER edges chose that side, which is why it rides on the attachment: a
   * caller that rebuilt `EdgeSides` field by field would silently drop it and
   * draw a different line from the one the pointer tests against.
   */
  const positions: Record<string, Point> = {
    one: { x: 0, y: -400 },
    two: { x: 0, y: 0 },
    three: { x: 0, y: 400 },
    sink: { x: 800, y: 0 },
  };

  const fanIn: Design = {
    ...design(positions),
    edges: ["one", "two", "three"].map((from) => ({
      id: `${from}-sink`,
      from: { nodeId: from },
      to: { nodeId: "sink" },
      mode: "sync" as const,
      fanout: 1,
    })),
  };

  const standoffs = (document: Design): number[] =>
    [...resolveEdgeAttachments(document, lookupIn(positions)).values()]
      .map((attachment) => attachment.toStub ?? 0)
      .sort((left, right) => left - right);

  it("stands each one a little further off than the last", () => {
    expect(new Set(standoffs(fanIn)).size).toBe(3);
  });

  it("steps them by the lane pitch", () => {
    const [first, second, third] = standoffs(fanIn);

    expect((second ?? 0) - (first ?? 0)).toBe(24);
    expect((third ?? 0) - (second ?? 0)).toBe(24);
  });

  it("leaves a side carrying one edge exactly where it was", () => {
    // Most sides carry one, and those must not move at all.
    const alone: Design = { ...fanIn, edges: [fanIn.edges[0]] } as Design;

    expect(standoffs(alone)).toEqual([ORTHOGONAL_STUB]);
  });

  it("draws the line the standoff says", () => {
    // The attachment and the drawn path have to agree, which is the whole
    // reason this is not a constant inside `buildEdgePath`.
    const attachments = resolveEdgeAttachments(fanIn, lookupIn(positions));
    const drawn = [...attachments.values()].map((attachment) => {
      const path = buildEdgePath(attachment.from, attachment.to, attachment);
      return Math.round(attachment.to.x - (path[path.length - 2]?.x ?? 0));
    });

    expect(drawn.sort((left, right) => left - right)).toEqual([24, 48, 72]);
  });
});

describe("what cannot move is routed first", () => {
  /*
   * An edge carrying declared waypoints does not consult the lanes at all — its
   * shape was decided by a layout that reserved it a route. Walking the
   * document in order let a FREE edge take that lane before the fixed one
   * had claimed it, and the fixed edge then drew straight through, because by
   * then it was not choosing anything.
   *
   * On the nine-node pipeline that put 288 units of an async edge exactly
   * underneath a sync one, and the only thing that gave it away was the dashes
   * reappearing at either end. scope-layered-layout
   */
  /*
   * Two edges whose middle runs want the SAME vertical lane and whose spans
   * along it overlap — both conditions matter, since two runs on one line at
   * disjoint heights are not sharing anything.
   */
  const positions: Record<string, Point> = {
    a: { x: 0, y: 0 },
    b: { x: 600, y: 400 },
    c: { x: 0, y: 300 },
    d: { x: 600, y: 700 },
  };

  /** The fixed edge is listed SECOND, which is what used to lose it the lane. */
  const bothWays: Design = {
    ...design(positions),
    edges: [
      { id: "free", from: { nodeId: "a" }, to: { nodeId: "b" }, mode: "sync", fanout: 1 },
      { id: "fixed", from: { nodeId: "c" }, to: { nodeId: "d" }, mode: "sync", fanout: 1 },
    ],
    routes: {
      fixed: {
        waypoints: [
          { x: 300, y: 300 },
          { x: 300, y: 700 },
        ],
      },
    },
  };

  const verticalSegmentOf = (document: Design, edgeId: string): number | undefined => {
    const attachment = resolveEdgeAttachments(document, lookupIn(positions)).get(edgeId);
    return attachment?.bends?.[0]?.x;
  };

  it("leaves the free edge off the lane a fixed one declared", () => {
    expect(verticalSegmentOf(bothWays, "free")).not.toBe(300);
  });

  it("keeps the fixed edge on the lane it was given", () => {
    expect(verticalSegmentOf(bothWays, "fixed")).toBe(300);
  });
});

describe("declared waypoints", () => {
  /*
   * `EdgeRoute.waypoints` has been in the schema since Phase 45 and the file format
   * has been writing it; until the layout learned to subdivide, nothing read it
   * back. It is the one thing that can put a line where `getClearBends` has no
   * freedom to reach — a single free coordinate cannot lift a route off the row
   * both its endpoints sit on.
   */
  const positions: Record<string, Point> = { a: { x: 0, y: 0 }, b: { x: 900, y: 0 } };

  const withWaypoints = (waypoints?: Point[]): Design => ({
    ...design(positions),
    ...(waypoints ? { routes: { "a-b": { waypoints } } } : {}),
  });

  const pathOf = (document: Design): Point[] => {
    const [attachment] = [...resolveEdgeAttachments(document, lookupIn(positions)).values()];
    if (!attachment) throw new Error("the one edge should have an attachment");
    return buildEdgePath(attachment.from, attachment.to, {
      fromSide: attachment.fromSide,
      toSide: attachment.toSide,
      ...(attachment.bends ? { bends: attachment.bends } : {}),
    });
  };

  it("takes the drawn line through a declared point", () => {
    const detour = { x: 450, y: -400 };
    const path = pathOf(withWaypoints([detour]));

    expect(path).toContainEqual(detour);
  });

  it("stays orthogonal through it", () => {
    // Every segment on one axis, which is what the staircase construction is
    // for: a waypoint off both stubs' lines needs a turn before it, not a
    // diagonal.
    const path = pathOf(withWaypoints([{ x: 450, y: -400 }]));

    path.forEach((point, index) => {
      const previous = path[index - 1];
      if (!previous) return;
      expect(point.x === previous.x || point.y === previous.y).toBe(true);
    });
  });

  it("drops a waypoint that lies past the stub it is heading for", () => {
    /*
     * A route is written by the layout, which knows where the two cards are and
     * not how far off them a particular edge stands — a side carrying three
     * edges nests them a lane apart, so a stub can be further out than the
     * lane exit was placed for. Walking to the waypoint and back to the stub
     * draws a reversal: right, then left, then in.
     */
    const past = pathOf(withWaypoints([{ x: 900, y: 0 }]));
    const reversals = past.filter((point, index) => {
      const a = past[index - 2];
      const b = past[index - 1];
      return a && b && (b.x - a.x) * (point.x - b.x) < 0;
    });

    expect(reversals).toHaveLength(0);
  });

  it("leaves an edge with none to the router", () => {
    expect(pathOf(withWaypoints())).toEqual(pathOf(withWaypoints([])));
  });
});

/**
 * The ports a card offers while an edge is in the air.
 *
 * A dot per SIDE was the first answer and it under-reported: a side already
 * carrying two edges was drawn with one dot at its middle, where dropping made
 * three ports and moved all of them — the user was shown a place no port
 * would end up.
 */
describe("buildCandidatePortPoints", () => {
  const fanned: Record<string, Point> = {
    hub: { x: 0, y: 0 },
    a: { x: 600, y: -200 },
    b: { x: 600, y: 0 },
    c: { x: 600, y: 200 },
  };

  const fan = (): Design => ({
    ...design(fanned),
    edges: ["a", "b", "c"].map((target) => ({
      id: `hub-${target}`,
      from: { nodeId: "hub" },
      to: { nodeId: target },
      mode: "sync" as const,
      fanout: 1,
    })),
  });

  const rightSlots = () =>
    buildCandidatePortPoints(lookupIn(fanned), "hub").filter(({ side }) => side === "right");

  it("offers every port a side has, in use or not", () => {
    /*
     * **It offered one per edge plus one until 2026-09-09**, on the argument that this is
     * "the arrangement the release produces". A drop names a PORT now, so the arrangement
     * depends on which one it lands on — and a preview that drew only the ports in use
     * left the others unreachable: no dot to aim at, so the release wrote nothing.
     *
     * Five, whatever the side is carrying. Three edges leave the hub's right here.
     */
    expect(rightSlots()).toHaveLength(5);
  });

  it("offers the same five on a side nothing uses", () => {
    // A port is a place on a card rather than a slot in a list, so an empty side has
    // exactly as many as a full one.
    const slots = buildCandidatePortPoints(lookupIn(fanned), "hub");

    expect(slots.filter(({ side }) => side === "left")).toHaveLength(5);
    expect(slots.filter(({ side }) => side === "top")).toHaveLength(5);
  });

  it("numbers them in the order a file reads them", () => {
    // Top to bottom on a vertical side. `EdgeRoute.slot` says why the file does not use
    // the resolver's own order, which counts from the low world coordinate.
    const byY = [...rightSlots()].sort((one, other) => other.point.y - one.point.y);

    expect(byY.map(({ slot }) => slot)).toEqual([0, 1, 2, 3, 4]);
  });

  it("puts them where the drop would put them", () => {
    // The whole point of showing them: every port an edge lands on is one of the dots
    // drawn, at the coordinate it is drawn at. The offered set is now the whole row, so
    // the landed set is a subset of it rather than equal to it.
    const base = fan();
    const withFourth: Design = {
      ...base,
      nodes: [...base.nodes, { id: "d", componentId: "app-server", replicas: 1 }],
      edges: [
        ...base.edges,
        { id: "hub-d", from: { nodeId: "hub" }, to: { nodeId: "d" }, mode: "sync", fanout: 1 },
      ],
    };
    const positions = { ...fanned, d: { x: 600, y: 400 } };
    const attachments = resolveEdgeAttachments(withFourth, lookupIn(positions));
    const landed = ["hub-a", "hub-b", "hub-c", "hub-d"]
      .map((id) => attachments.get(id)?.from.y ?? 0)
      .sort((left, right) => left - right);

    const offered = rightSlots().map(({ point }) => point.y);

    expect(landed).toHaveLength(4);
    for (const at of landed) expect(offered).toContain(at);
  });
});
