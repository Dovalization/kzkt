import { DesignDocument, fromDesignDocument, toDesignDocument } from "kzkt/design/format/document";
import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildCandidatePortPoints } from "@/board/edge-slots";
import { resolvePositions } from "@/board/layout";
import { getCardBounds } from "@/board/node-geometry";
import { getCandidateHitRadius, pickAt } from "@/board/picking";
import { getTargetScale, setTargetScale } from "@/board/pointer-targets";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";
import { getRouteAfterRelease } from "@/board/release-route";
import { buildAlignedOffsets } from "@/board/side-geometry";

import type { EndpointLookup } from "@/board/edge-attachments";
import type { Design } from "kzkt/design/design";

/**
 * A port somebody fixed, and the three things that have to be true about it.
 *
 * A side offers a fixed row of ports that hold still when an edge joins or leaves, which
 * is what makes one worth naming: slot 1 is the same point on the card whatever else is
 * attached. Before that it was an index into a list that changed shape.
 *
 * The reading order is the file's, not the resolver's — top to bottom on a vertical side.
 * `EdgeRoute.slot` says why, and the resolver inverts it once.
 */

const REGISTRY = loadComponentRegistry();
const PROJECTOR = buildProjector(DEFAULT_CAMERA, { width: 1200, height: 800 });

const design = (routes?: Design["routes"]): Design => ({
  schema: "sdc/design@1",
  title: "Pinned",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "db", component: "storage.sql", replicas: 1 },
  ],
  edges: [{ id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 }],
  layout: { api: { x: 0, y: 0 }, db: { x: 600, y: 0 } },
  ...(routes ? { routes } : {}),
});

const lookupIn = (document: Design): EndpointLookup => {
  const positions = resolvePositions(document);
  return (id) => {
    const position = positions.get(id);
    const node = document.nodes.find((each) => each.id === id);
    return position && node ? { position, component: REGISTRY.get(node.component) } : undefined;
  };
};

const anchorOf = (document: Design, end: "from" | "to") => {
  const attachment = resolveEdgeAttachments(document, lookupIn(document)).get("api-db");
  if (!attachment) throw new Error("the fixture lost its edge");
  return attachment[end];
};

describe("a port somebody fixed", () => {
  it("changes nothing at all when nobody has fixed one", () => {
    /*
     * The additive proof, and it is the test to write first: a mechanism declaring
     * nothing has to be provably free. `ROADMAP.md` records the rule after the corpus
     * retune — land the mechanism, land the numbers separately.
     */
    const free = anchorOf(design(), "from");
    const sided = anchorOf(design({ "api-db": { from: { side: "right" } } }), "from");

    expect(sided).toEqual(free);
  });

  it("takes the port it names, counted from the TOP of a vertical side", () => {
    // Slot 0 is the topmost port on `left` and `right`. World y grows upward, so the
    // resolver counts the same side from the bottom and inverts once.
    const card = getCardBounds({ x: 0, y: 0 });
    const fixedDesign = design({ "api-db": { from: { side: "right", slot: 0 } } });

    expect(anchorOf(fixedDesign, "from").y).toBeGreaterThan(0);
    expect(anchorOf(fixedDesign, "from").y).toBeLessThan(card.maxY);
    // The bottom port is the mirror of the top one.
    expect(anchorOf(design({ "api-db": { from: { side: "right", slot: 4 } } }), "from").y).toBe(
      -anchorOf(fixedDesign, "from").y,
    );
  });

  it("clamps a slot past the end of the side rather than refusing it", () => {
    /*
     * A file can name any non-negative slot and a side has five ports, so the resolver
     * has to answer for `slot: 9` — from an older document, or a hand edit. Clamping to
     * the last port is the same degradation an out-of-range index has everywhere else
     * here, and it keeps the edge drawn.
     */
    const past = design({ "api-db": { from: { side: "right", slot: 9 } } });
    const last = design({ "api-db": { from: { side: "right", slot: 4 } } });

    expect(anchorOf(past, "from")).toEqual(anchorOf(last, "from"));
  });

  it("survives a round trip through the file, schema included", () => {
    // Parsed on the way back rather than merely re-read, because the schema is what a
    // file coming from anywhere else goes through — `toRoundedRoute` spreads the end whole,
    // so a slot only survives if `EdgeRoute` declares it.
    const fixedDesign = design({ "api-db": { from: { side: "right", slot: 1 } } });
    const parsed = DesignDocument.parse(
      JSON.parse(JSON.stringify(toDesignDocument(fixedDesign))) as unknown,
    );

    expect(fromDesignDocument(parsed).routes?.["api-db"]?.from).toEqual({
      side: "right",
      slot: 1,
    });
  });
});

/**
 * A fixed port is a fixed point, and the free claims fill the gaps around it.
 *
 * Until 2026-09-10 a fixed port went through the same two passes as a free claim, as a
 * preference — and the passes assume the asks arrive non-decreasing, which a fixed port breaks.
 * A free neighbour whose midpoint rounded to the fixed port's port took it and shoved the fixed port up
 * one, with the document unchanged. That was the mechanism behind "the ports jump up and
 * down when cards are dragged". P1 in `scope-edge-model.md`; ADR-039.
 */
describe("a fixed port against its free neighbours", () => {
  // A 120-tall card's side, inset a step each end: five ports at -48, -24, 0, 24, 48.
  const span = { low: -60, high: 60 };
  const centre = [undefined, 0, undefined];

  it("keeps its port whatever the neighbours ask for", () => {
    for (const wanted of [
      [-30, 0, 30],
      [-10, 0, 10],
      [0, 10, 20],
      [10, 20, 30],
    ]) {
      expect(buildAlignedOffsets(span, wanted, centre)[1]).toBe(0);
    }
  });

  it("changes nothing when nobody has fixed", () => {
    for (const wanted of [
      [-30, 0, 30],
      [-10, 0, 10],
      [0, 10, 20],
      [0, 0, 0, 0, 0],
    ]) {
      expect(buildAlignedOffsets(span, wanted, [])).toEqual(buildAlignedOffsets(span, wanted));
    }
  });

  it("puts a free claim that asks for the fixed port into the nearest gap on its own side", () => {
    // The first claim heads a little below the centre, the last a little above it.
    expect(buildAlignedOffsets(span, [-10, 0, 10], centre)).toEqual([-24, 0, 24]);
  });

  it("keeps a free run inside its gap rather than crossing a fixed port", () => {
    // Three claims all wanting the top half, with a fixed port at the second port: the gap
    // above the fixed port holds one, so the run compresses there rather than crossing.
    const placed = buildAlignedOffsets(span, [20, 30, 40, 0], [undefined, undefined, undefined, 1]);

    expect(placed[3]).toBe(24);
    expect(placed.slice(0, 3).every((at) => at > 24 || at < 24)).toBe(true);
    expect(placed.slice(0, 3)).not.toContain(24);
  });

  it("gives two fixed ports on one port to the earlier claim, and steps the later one outward", () => {
    expect(buildAlignedOffsets(span, [0, 0], [1, 1])).toEqual([24, 48]);
    expect(buildAlignedOffsets(span, [0, 0], [-1, -1])).toEqual([-24, -48]);
  });

  it("falls back to the compressed layout only when every port is fixed and more arrive", () => {
    const allPinned = buildAlignedOffsets(span, [0, 0, 0, 0, 0, 0], [-2, -1, 0, 1, 2, undefined]);

    expect(allPinned).toHaveLength(6);
  });
});

describe("what a drop writes", () => {
  const routeAfter = (onto: { side?: "top" | "right" | "bottom" | "left"; slot?: number }) => {
    const document = design({ "api-db": { from: { side: "right", slot: 2 } } });
    const edge = document.edges[0];
    if (!edge) throw new Error("the fixture lost its edge");

    return getRouteAfterRelease(document, REGISTRY, { edge, end: "from", onto });
  };

  it("names the port when the drop landed on one", () => {
    expect(routeAfter({ side: "top", slot: 3 })?.from).toEqual({ side: "top", slot: 3 });
  });

  it("hands the end to the board when the drop landed on the face", () => {
    // A face means "you choose". The board chooses the side that faces `db`, which sits
    // to the right, and the fixed port goes: a fixed port that survived a face drop would be a decision
    // nobody could take back with the gesture that made it.
    expect(routeAfter({})?.from).toEqual({ side: "right" });
  });

  it("writes nothing when the end is dropped back on its own port", () => {
    expect(routeAfter({ side: "right", slot: 2 })).toBeUndefined();
  });
});

describe("the dots and the file agree about which port is which", () => {
  it("numbers every dot the way the resolver reads it back", () => {
    /*
     * The discipline the scope note asked for: drop on every dot a card draws and read
     * the same slot back. A dot that claimed to be slot 1 and resolved to a different
     * port would fixed port something nobody aimed at.
     */
    const document = design();
    const dots = buildCandidatePortPoints(lookupIn(document), "api").filter(
      ({ side }) => side === "right",
    );

    expect(dots.length).toBeGreaterThan(0);
    for (const dot of dots) {
      const fixedDesign = design({ "api-db": { from: { side: "right", slot: dot.slot } } });

      expect(anchorOf(fixedDesign, "from").y).toBeCloseTo(dot.point.y, 6);
    }
  });
});

describe("a card that declares no out port", () => {
  /**
   * The four datastores declare no `out`, and `getOutPortName` gated the whole port HIT on
   * having one — so a store drew five dots per side that could not be hit, and every drop
   * on one resolved to the card's face with the side and the port both discarded.
   *
   * That is `ports` gating the geometry, which `getOutPortName`'s own note says it must not
   * do. Invariant 7: `accepts` ranks, it never forbids, and the same holds for `ports`.
   */
  const sql = REGISTRY.get("storage.sql");

  it("declares none, which is the premise", () => {
    expect(sql?.ports.out).toBeUndefined();
  });

  it("still answers a drop on one of its dots with that dot", () => {
    const document = design();
    const dot = buildCandidatePortPoints(lookupIn(document), "db").find(
      ({ side }) => side === "top",
    );
    if (!dot) throw new Error("a card offers ports on every side");

    const hit = pickAt(document, REGISTRY, PROJECTOR, PROJECTOR.project(dot.point), {
      isHoldingSomething: true,
      candidateNodeId: "db",
    });

    expect(hit).toMatchObject({ kind: "port", nodeId: "db", side: "top", slot: dot.slot });
  });

  it("names no port to leave by, so a drag cannot start there", () => {
    // The half that genuinely needs the registry's name: a new edge records which port it
    // left by, and a component with no `out` has none to record.
    const document = design();
    const dot = buildCandidatePortPoints(lookupIn(document), "db").find(
      ({ side }) => side === "top",
    );
    if (!dot) throw new Error("a card offers ports on every side");

    const hit = pickAt(document, REGISTRY, PROJECTOR, PROJECTOR.project(dot.point), {
      isHoldingSomething: true,
      candidateNodeId: "db",
    });

    expect(hit?.kind === "port" ? hit.portName : "not a port").toBeUndefined();
  });
});

describe("the targets a test can turn up", () => {
  /**
   * `pointer-targets.ts` is a test aid and it earns a test of its own for one reason: it
   * multiplies the pointer path, so a mistake there is a mistake in every hit on the
   * board rather than in a debug surface nobody ships.
   */
  const at = { x: 0, y: 0 };

  it("is the shipped size until something asks otherwise", () => {
    expect(getTargetScale()).toBe(1);
  });

  it("grows the hit radius a drop is judged by", () => {
    const shipped = getCandidateHitRadius(PROJECTOR, at);
    setTargetScale(3);

    expect(getCandidateHitRadius(PROJECTOR, at)).toBeCloseTo(shipped * 3, 6);
    setTargetScale(1);
  });

  it("refuses to shrink a target, whatever the address bar says", () => {
    // Fed from a URL somebody types. Zero would make every mark unhittable while looking
    // like nothing had happened, which is the worst failure a debug knob can have.
    for (const asked of [0, -4, Number.NaN]) {
      setTargetScale(asked);
      expect(getTargetScale()).toBe(1);
    }
  });
});
