import { DesignDocument, fromDesignDocument, toDesignDocument } from "kzkt/design/format/document";
import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { resolveEdgeAnchors } from "@/board/edge-anchors";
import { candidateSlots } from "@/board/edge-slots";
import { AUTOMATIC, fixEdgeSide } from "@/board/interaction/route-commands";
import { resolvePositions } from "@/board/layout";
import { nodeBounds } from "@/board/node-geometry";
import { candidateReach, pickAt } from "@/board/picking";
import { setTargetScale, targetScale } from "@/board/pointer-targets";
import { createProjector, DEFAULT_CAMERA } from "@/board/projection";

import type { EndpointLookup } from "@/board/edge-anchors";
import type { Design, EdgeRoute } from "kzkt/design/design";

/**
 * A port somebody pinned, and the three things that have to be true about it.
 *
 * A side offers a fixed row of ports that hold still when an edge joins or leaves, which
 * is what makes one worth naming: slot 1 is the same point on the card whatever else is
 * attached. Before that it was an index into a list that changed shape.
 *
 * The reading order is the file's, not the resolver's — top to bottom on a vertical side.
 * `EdgeRoute.slot` says why, and the resolver inverts it once.
 */

const REGISTRY = loadComponentRegistry();
const PROJECTOR = createProjector(DEFAULT_CAMERA, { width: 1200, height: 800 });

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
  const attachment = resolveEdgeAnchors(document, lookupIn(document)).get("api-db");
  if (!attachment) throw new Error("the fixture lost its edge");
  return attachment[end];
};

describe("a port somebody pinned", () => {
  it("changes nothing at all when nobody has pinned one", () => {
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
    const card = nodeBounds({ x: 0, y: 0 });
    const pinned = design({ "api-db": { from: { side: "right", slot: 0 } } });

    expect(anchorOf(pinned, "from").y).toBeGreaterThan(0);
    expect(anchorOf(pinned, "from").y).toBeLessThan(card.maxY);
    // The bottom port is the mirror of the top one.
    expect(anchorOf(design({ "api-db": { from: { side: "right", slot: 4 } } }), "from").y).toBe(
      -anchorOf(pinned, "from").y,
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
    // file coming from anywhere else goes through — `routeValue` spreads the end whole,
    // so a slot only survives if `EdgeRoute` declares it.
    const pinned = design({ "api-db": { from: { side: "right", slot: 1 } } });
    const parsed = DesignDocument.parse(
      JSON.parse(JSON.stringify(toDesignDocument(pinned))) as unknown,
    );

    expect(fromDesignDocument(parsed).routes?.["api-db"]?.from).toEqual({
      side: "right",
      slot: 1,
    });
  });
});

describe("what a drop writes", () => {
  const routeAfter = (slot?: number): EdgeRoute | undefined => {
    const fixed = fixEdgeSide(design(), "api-db", "from", "right", slot);
    if (!fixed || fixed.command.op !== "setEdgeRoute") throw new Error("expected a route write");
    return fixed.command.route;
  };

  it("names the port when the drop landed on one", () => {
    expect(routeAfter(2)?.from).toEqual({ side: "right", slot: 2 });
  });

  it("clears a pin when the drop named no port", () => {
    /*
     * Dropping on a side's face means "this side, anywhere". A pin that survived that
     * would be a decision nobody could take back with the gesture that made it — the card
     * draws one dot per side at rest, and that dot names no slot.
     */
    expect(routeAfter()?.from).toEqual({ side: "right" });
  });

  it("clears the whole end when the reader asks for automatic", () => {
    const fixed = fixEdgeSide(
      design({ "api-db": { from: { side: "right", slot: 2 } } }),
      "api-db",
      "from",
      AUTOMATIC,
    );

    expect(fixed?.command.op).toBe("unsetEdgeRoute");
  });
});

describe("the dots and the file agree about which port is which", () => {
  it("numbers every dot the way the resolver reads it back", () => {
    /*
     * The discipline the scope note asked for: drop on every dot a card draws and read
     * the same slot back. A dot that claimed to be slot 1 and resolved to a different
     * port would pin something nobody aimed at.
     */
    const document = design();
    const dots = candidateSlots(lookupIn(document), "api").filter(({ side }) => side === "right");

    expect(dots.length).toBeGreaterThan(0);
    for (const dot of dots) {
      const pinned = design({ "api-db": { from: { side: "right", slot: dot.slot } } });

      expect(anchorOf(pinned, "from").y).toBeCloseTo(dot.point.y, 6);
    }
  });
});

describe("a card that declares no out port", () => {
  /**
   * The four datastores declare no `out`, and `outPortKey` gated the whole port HIT on
   * having one — so a store drew five dots per side that could not be hit, and every drop
   * on one resolved to the card's face with the side and the port both discarded.
   *
   * That is `ports` gating the geometry, which `outPortKey`'s own note says it must not
   * do. Invariant 7: `accepts` ranks, it never forbids, and the same holds for `ports`.
   */
  const sql = REGISTRY.get("storage.sql");

  it("declares none, which is the premise", () => {
    expect(sql?.ports.out).toBeUndefined();
  });

  it("still answers a drop on one of its dots with that dot", () => {
    const document = design();
    const dot = candidateSlots(lookupIn(document), "db").find(({ side }) => side === "top");
    if (!dot) throw new Error("a card offers ports on every side");

    const hit = pickAt(document, REGISTRY, PROJECTOR, PROJECTOR.project(dot.point), {
      isHolding: true,
      candidateNode: "db",
    });

    expect(hit).toMatchObject({ kind: "port", nodeId: "db", anchorSide: "top", slot: dot.slot });
  });

  it("names no port to leave by, so a drag cannot start there", () => {
    // The half that genuinely needs the registry's name: a new edge records which port it
    // left by, and a component with no `out` has none to record.
    const document = design();
    const dot = candidateSlots(lookupIn(document), "db").find(({ side }) => side === "top");
    if (!dot) throw new Error("a card offers ports on every side");

    const hit = pickAt(document, REGISTRY, PROJECTOR, PROJECTOR.project(dot.point), {
      isHolding: true,
      candidateNode: "db",
    });

    expect(hit?.kind === "port" ? hit.port : "not a port").toBeUndefined();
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
    expect(targetScale()).toBe(1);
  });

  it("grows the reach a drop is judged by", () => {
    const shipped = candidateReach(PROJECTOR, at);
    setTargetScale(3);

    expect(candidateReach(PROJECTOR, at)).toBeCloseTo(shipped * 3, 6);
    setTargetScale(1);
  });

  it("refuses to shrink a target, whatever the address bar says", () => {
    // Fed from a URL somebody types. Zero would make every mark unhittable while looking
    // like nothing had happened, which is the worst failure a debug knob can have.
    for (const asked of [0, -4, Number.NaN]) {
      setTargetScale(asked);
      expect(targetScale()).toBe(1);
    }
  });
});
