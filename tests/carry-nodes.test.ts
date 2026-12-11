import { describe, expect, it } from "vitest";

import { GRID_STEP, SNAP_STEPS, snapPoint } from "@/board/grid";
import { buildLandingPositions, withCarriedNodes } from "@/board/interaction/carry-nodes";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/**
 * Where a carried selection lands.
 *
 * The property under test is that a selection keeps its SHAPE, which is what a
 * per-frame snapped delta destroyed: two cards at different phases converged,
 * half a card width at the coarsest step, from a gesture that said "move these
 * together".
 */

const COARSE = SNAP_STEPS[SNAP_STEPS.length - 1] ?? GRID_STEP;
const carry = (origins: Record<string, Point>, grabbed: string) => ({
  origins: new Map(Object.entries(origins)),
  grabbed,
});

/** The offset between two landed cards, or a failure that names itself. */
const offsetIn = (landed: ReadonlyMap<string, Point>, from: string, to: string): Point => {
  const [one, other] = [landed.get(from), landed.get(to)];
  if (!one || !other) throw new Error(`both ${from} and ${to} should have landed`);

  return { x: other.x - one.x, y: other.y - one.y };
};

describe("a carried selection keeps its shape", () => {
  it("preserves every relative offset, even off-phase and at the coarsest step", () => {
    /*
     * `b` sits at a position no snap step lands on. Under a per-frame snapped
     * delta it walks toward `a`; here the offset between them is whatever it was
     * once each is on the ladder, and it does not change again.
     */
    const held = carry({ a: { x: 0, y: 0 }, b: { x: 37, y: 53 } }, "a");
    const landed = buildLandingPositions(held, { x: COARSE * 3, y: COARSE * 2 }, COARSE);

    expect(offsetIn(landed, "a", "b")).toEqual(snapPoint({ x: 37, y: 53 }, COARSE));
  });

  it("keeps the offset constant across every frame of one gesture", () => {
    const held = carry({ a: { x: 0, y: 0 }, b: { x: 37, y: 53 } }, "a");
    const offsets = [1, 4, 9, 17].map((steps) => {
      return offsetIn(
        buildLandingPositions(held, { x: GRID_STEP * steps, y: 0 }, GRID_STEP),
        "a",
        "b",
      ).x;
    });

    expect(new Set(offsets).size).toBe(1);
  });

  it("puts every card on the ladder", () => {
    const held = carry({ a: { x: 7, y: 11 }, b: { x: 37, y: 53 } }, "a");
    const landed = buildLandingPositions(held, { x: GRID_STEP * 5, y: GRID_STEP }, GRID_STEP);

    for (const point of landed.values()) {
      expect(point).toEqual(snapPoint(point, GRID_STEP));
    }
  });
});

describe("what a carry does not do", () => {
  it("lands nothing at all until the GRABBED card crosses a cell", () => {
    /*
     * The trap this rule leaves. At a zero snapped delta the formula still reads
     * `snapPoint(origin)`, so a nudge that crosses nothing would normalise a
     * selection without moving it — and the caller skips only cards already
     * where they are, so it would dispatch a move nobody asked for.
     *
     * "Crosses a cell" rather than "travels half a step", because the threshold
     * depends on where in its cell the grabbed card started. At x 7 the boundary
     * is 5 units away and at x 0 it is 12, which is the same arithmetic the
     * per-frame drag has always used — the change here is only that the travel
     * is measured from the grab.
     */
    const held = carry({ a: { x: 7, y: 11 }, b: { x: 37, y: 53 } }, "a");

    expect(buildLandingPositions(held, { x: 0, y: 0 }, GRID_STEP).size).toBe(0);
    expect(buildLandingPositions(held, { x: 4, y: 0 }, GRID_STEP).size).toBe(0);
    expect(buildLandingPositions(held, { x: GRID_STEP, y: 0 }, GRID_STEP).size).toBe(2);
  });

  it("says nothing when the grabbed card is not among the carried", () => {
    expect(
      buildLandingPositions(carry({ a: { x: 0, y: 0 } }, "ghost"), { x: 99, y: 0 }, GRID_STEP).size,
    ).toBe(0);
  });

  it("measures travel from the GRAB, so re-asking the same travel is idempotent", () => {
    // The caller keeps its anchor at the grab rather than walking it forward,
    // which is what stops a slow drag losing steps to rounding.
    const held = carry({ a: { x: 0, y: 0 } }, "a");
    const once = buildLandingPositions(held, { x: GRID_STEP * 2, y: 0 }, GRID_STEP);
    const again = buildLandingPositions(held, { x: GRID_STEP * 2, y: 0 }, GRID_STEP);

    expect(once).toEqual(again);
  });
});

/**
 * The document as a carry would leave it — which is what the renderer draws,
 * since a carry writes nothing until it lands.
 */
const design = (): Design => ({
  schema: "sdc/design@1",
  title: "Carrying",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "store", component: "storage.sql", replicas: 1 },
    { id: "cache", component: "cache.memory", replicas: 1 },
  ],
  edges: [],
  layout: { api: { x: 0, y: 0 }, store: { x: 480, y: 0 }, cache: { x: 0, y: 300, layer: 4 } },
});

describe("the design a carry provisionally leaves", () => {
  it("moves the carried cards and leaves every other one alone", () => {
    const shown = withCarriedNodes(design(), new Map([["api", { x: 96, y: 48 }]]), GRID_STEP);

    expect(shown.layout?.api).toMatchObject({ x: 96, y: 48 });
    expect(shown.layout?.store).toEqual({ x: 480, y: 0 });
    // The document itself is untouched — nothing is written until it lands.
    expect(design().layout?.api).toEqual({ x: 0, y: 0 });
  });

  it("lifts the carried cards above everything, whatever layer the board is on", () => {
    const shown = withCarriedNodes(design(), new Map([["api", { x: 96, y: 48 }]]), GRID_STEP);
    const lifted = shown.layout?.api?.layer;

    // `cache` is on layer 4, so a carried card has to clear that and not merely
    // clear zero.
    expect(lifted).toBeGreaterThan(4);
  });

  it("keeps a multi-card carry in the paint order it already had", () => {
    const shown = withCarriedNodes(
      design(),
      new Map([
        ["cache", { x: 0, y: 600 }],
        ["api", { x: 96, y: 48 }],
      ]),
      GRID_STEP,
    );

    // `api` is on layer 0 and `cache` on 4, so `cache` stays in front of it.
    expect(shown.layout?.cache?.layer).toBeGreaterThan(shown.layout?.api?.layer ?? 0);
  });

  it("puts the landing on the ladder, so nothing jumps when the drop commits", () => {
    const shown = withCarriedNodes(design(), new Map([["api", { x: 7, y: 19 }]]), GRID_STEP);

    expect(shown.layout?.api).toMatchObject(snapPoint({ x: 7, y: 19 }, GRID_STEP));
  });

  it("hands back the design itself when nothing is carried", () => {
    const document = design();

    expect(withCarriedNodes(document, new Map(), GRID_STEP)).toBe(document);
    expect(withCarriedNodes(document, new Map([["gone", { x: 0, y: 0 }]]), GRID_STEP)).toBe(
      document,
    );
  });
});
