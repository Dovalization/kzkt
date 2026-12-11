import { toCanonicalDesignForm } from "kzkt/design/canonical-form";
import { applyCommands } from "kzkt/design/commands";
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { FINEST_STEP, GRID_STEP, isSnapped, SNAP_STEPS } from "@/board/grid";
import { dragTarget, nodeDragCommands } from "@/board/interaction/drag-nodes";
import { planBringToFront, planSendToBack } from "@/board/interaction/layer-commands";
import { planMove } from "@/board/interaction/move-command";
import { buildPlacedNodes } from "@/board/layout";
import { buildNodeSelection } from "@/board/store";

import type { Design, LayoutHint, NodeInstance } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * Which node paints in front of which — the document half of it.
 *
 * `buildPlacedNodes` is the only place that order is decided, so this is also where
 * the painter and the picker are fixed to one answer: `renderableNodes` passes
 * this list straight through and `pickAt` reduces over it taking the last on a
 * tie. A test that a card is drawn over another card would need Pixi; a test
 * that they arrive in the right ORDER needs none of it.
 */

const node = (id: string): NodeInstance => ({ id, component: "compute.app_server", replicas: 1 });

const design = (layout: Record<string, LayoutHint>): Design => ({
  schema: "sdc/design@1",
  title: "Layers",
  nodes: [node("first"), node("second"), node("third")],
  edges: [],
  layout,
});

const FLAT: Record<string, LayoutHint> = {
  first: { x: 0, y: 0 },
  second: { x: 40, y: 0 },
  third: { x: 80, y: 0 },
};

/** Back to front, which is the order everything downstream consumes. */
const painted = (document: Design): string[] =>
  buildPlacedNodes(document).map(({ node: each }) => each.id);

const dispatched = (document: Design, plan: { commands: Command[] } | undefined): Design => {
  if (!plan) throw new Error("expected a restack");
  return applyCommands(document, plan.commands).design;
};

describe("buildPlacedNodes — paint order", () => {
  it("is document order on a board nobody has restacked", () => {
    expect(painted(design(FLAT))).toEqual(["first", "second", "third"]);
  });

  it("puts a higher layer in front of a lower one", () => {
    const document = design({ ...FLAT, first: { x: 0, y: 0, layer: 3 } });

    expect(painted(document)).toEqual(["second", "third", "first"]);
  });

  it("breaks a shared layer on document order, so absent means zero", () => {
    // The load-bearing half of the sort being stable: `layer: 0` everywhere has
    // to mean exactly what the board did before layers existed.
    const document = design({ ...FLAT, second: { x: 40, y: 0, layer: 0 } });

    expect(painted(document)).toEqual(["first", "second", "third"]);
  });

  it("reads a negative layer as behind an untouched node", () => {
    const document = design({ ...FLAT, third: { x: 80, y: 0, layer: -1 } });

    expect(painted(document)).toEqual(["third", "first", "second"]);
  });
});

describe("planBringToFront", () => {
  it("puts the selection in front of everything else", () => {
    const document = design(FLAT);
    const after = dispatched(document, planBringToFront(document, buildNodeSelection(["first"])));

    expect(painted(after)).toEqual(["second", "third", "first"]);
  });

  it("keeps the selection's own order when several move together", () => {
    const document = design(FLAT);
    const after = dispatched(
      document,
      planBringToFront(document, buildNodeSelection(["first", "second"])),
    );

    expect(painted(after)).toEqual(["third", "first", "second"]);
  });

  it("does nothing to a selection already in front", () => {
    const document = design({ ...FLAT, third: { x: 80, y: 0, layer: 2 } });

    expect(planBringToFront(document, buildNodeSelection(["third"]))).toBeUndefined();
  });

  it("does nothing to the last node of a flat board, which is already in front", () => {
    // The case layer numbers cannot answer: every node here is on layer zero and
    // `third` paints in front purely because document order broke the tie. Asking
    // the layers would call it "not yet in front" and write a no-op edit.
    const document = design(FLAT);

    expect(planBringToFront(document, buildNodeSelection(["third"]))).toBeUndefined();
  });

  it("moves a front-most node that another node is not behind", () => {
    // The other half of that: `third` paints last, but `first` and `third`
    // together do not occupy the front — `second` is between them.
    const document = design(FLAT);
    const after = dispatched(
      document,
      planBringToFront(document, buildNodeSelection(["first", "third"])),
    );

    expect(painted(after)).toEqual(["second", "first", "third"]);
  });

  it("does nothing when everything is selected", () => {
    const document = design(FLAT);

    expect(
      planBringToFront(document, buildNodeSelection(["first", "second", "third"])),
    ).toBeUndefined();
  });

  it("does nothing for an empty selection", () => {
    expect(planBringToFront(design(FLAT), buildNodeSelection([]))).toBeUndefined();
  });

  it("names what it did, for the history entry", () => {
    const document = design(FLAT);

    expect(planBringToFront(document, buildNodeSelection(["first"]))?.label).toBe(
      "brought a node to the front",
    );
    expect(planBringToFront(document, buildNodeSelection(["first", "second"]))?.label).toBe(
      "brought 2 nodes to the front",
    );
  });
});

describe("planSendToBack", () => {
  it("puts the selection behind everything else", () => {
    const document = design(FLAT);
    const after = dispatched(document, planSendToBack(document, buildNodeSelection(["third"])));

    expect(painted(after)).toEqual(["third", "first", "second"]);
  });

  it("keeps the selection's own order when several move together", () => {
    const document = design(FLAT);
    const after = dispatched(
      document,
      planSendToBack(document, buildNodeSelection(["second", "third"])),
    );

    expect(painted(after)).toEqual(["second", "third", "first"]);
  });

  it("does nothing to a selection already at the back", () => {
    const document = design(FLAT);

    expect(planSendToBack(document, buildNodeSelection(["first"]))).toBeUndefined();
  });

  it("names what it did, for the history entry", () => {
    expect(planSendToBack(design(FLAT), buildNodeSelection(["third"]))?.label).toBe(
      "sent a node to the back",
    );
  });
});

describe("a restack as a document edit", () => {
  it("moves the node without moving it — the position is untouched", () => {
    const document = design(FLAT);
    const after = dispatched(document, planBringToFront(document, buildNodeSelection(["first"])));

    expect(after.layout?.first).toMatchObject({ x: 0, y: 0 });
  });

  it("keeps whatever else the hint was carrying", () => {
    // `LayoutHint` is a loose object on purpose — a second renderer's own keys
    // must survive an edit made by this one.
    const document = design({ ...FLAT, first: { x: 0, y: 0, gridCell: "A1" } });
    const after = dispatched(document, planBringToFront(document, buildNodeSelection(["first"])));

    expect(after.layout?.first).toMatchObject({ gridCell: "A1" });
  });

  it("gives a node with no hint at all the position it was already drawn at", () => {
    // `layout` is sparse, so restacking has to pin the fallback rather than drop
    // the node to the origin — `move` needs a whole hint and there is only one
    // right answer for where.
    const document: Design = { ...design(FLAT), layout: { third: { x: 80, y: 0 } } };
    const placedFirst = buildPlacedNodes(document).find(({ node: each }) => each.id === "first");
    const after = dispatched(document, planBringToFront(document, buildNodeSelection(["first"])));

    expect(after.layout?.first).toMatchObject({ ...placedFirst?.position });
  });

  it("changes nothing semantic, so the diff and the solve cache ignore it", () => {
    // Layout, not semantics — invariant 5. The same property a drag has, and the
    // reason restacking needs no new command: it is a `move`.
    const document = design(FLAT);
    const after = dispatched(document, planBringToFront(document, buildNodeSelection(["first"])));

    expect(toCanonicalDesignForm(after)).toBe(toCanonicalDesignForm(document));
  });

  it("is undone exactly, back to the order it started in", () => {
    const document = design({ ...FLAT, first: { x: 0, y: 0, layer: 5 } });
    const plan = planBringToFront(document, buildNodeSelection(["second", "third"]));
    if (!plan) throw new Error("expected a restack");

    const applied = applyCommands(document, plan.commands);
    const reverted = applyCommands(applied.design, [applied.inverse]);

    expect(painted(reverted.design)).toEqual(painted(document));
    expect(reverted.design.layout).toEqual(document.layout);
  });
});

/**
 * `move` replaces the whole `LayoutHint`, so a caller that builds one from a
 * position alone silently drops `layer`. Both callers go through `planMove` for
 * that reason.
 *
 * Found by a clarity review of `src/design/`, not by a test — dragging a node
 * that had been brought to front dropped it behind everything again, and
 * nothing here noticed.
 */
describe("planMove", () => {
  const placed = design({ ...FLAT, second: { x: 10, y: 20, layer: 7 } });

  it("keeps the layer a node was already on", () => {
    const moved = applyCommands(placed, [
      planMove(placed, "second", { x: 36, y: 24 }, FINEST_STEP),
    ]).design;

    expect(moved.layout?.second).toEqual({ x: 36, y: 24, layer: 7 });
  });

  it("keeps renderer extras, since a hint is a loose object on purpose", () => {
    const withExtras = design({ ...FLAT, second: { x: 0, y: 0, collapsed: true } as LayoutHint });

    const moved = applyCommands(withExtras, [
      planMove(withExtras, "second", { x: 12, y: 24 }, FINEST_STEP),
    ]).design;

    expect(moved.layout?.second).toMatchObject({ x: 12, y: 24, collapsed: true });
  });

  it("sets a layer when asked, which is what a restack does", () => {
    const moved = applyCommands(placed, [
      planMove(placed, "second", { x: 12, y: 24 }, FINEST_STEP, 2),
    ]).design;

    expect(moved.layout?.second?.layer).toBe(2);
  });

  it("adds no layer to a node that never had one", () => {
    const moved = applyCommands(placed, [
      planMove(placed, "third", { x: 12, y: 24 }, FINEST_STEP),
    ]).design;

    expect(moved.layout?.third).toEqual({ x: 12, y: 24 });
  });

  /** The shape `dragNodes` builds — a batch of moves under one gesture. */
  it("survives a whole drag, not just one frame", () => {
    const frames = [36, 84, 120].reduce(
      (document, x) =>
        applyCommands(document, [planMove(document, "second", { x, y: 24 }, FINEST_STEP)]).design,
      placed,
    );

    expect(frames.layout?.second).toEqual({ x: 120, y: 24, layer: 7 });
  });
});

/**
 * Snapping, in the one funnel every position change goes through.
 *
 * `planMove` is where it happens rather than at the two call sites, because a
 * snap somebody has to remember is a snap somebody forgets — and the point of
 * quantised coordinates is that there is no way to write an unquantised one.
 * Phase 31.5.
 */
describe("what a move does to a coordinate", () => {
  const placed = design({ ...FLAT, second: { x: 0, y: 0 } });

  it("puts a node on the grid, whatever the pointer said", () => {
    // The value that started all of this: a raw world delta writes
    // `x: 128.34719`, and a coordinate should be a number somebody could have
    // chosen.
    const moved = applyCommands(placed, [
      planMove(placed, "second", { x: 128.34719, y: 61.5 }, GRID_STEP),
    ]).design;

    // Derived from the step rather than written down: this test is about
    // rounding, and hard-coding the answer would make it fail for a change to
    // the grid, which is a different subject.
    expect(moved.layout?.second).toEqual({
      x: Math.round(128.34719 / GRID_STEP) * GRID_STEP,
      y: Math.round(61.5 / GRID_STEP) * GRID_STEP,
    });
  });

  it("is identity on a point already there, so a restack cannot drag a node", () => {
    // `layer-commands` passes a node's own position straight back through to
    // change its layer. If that were not identity, changing what draws in front
    // would move things sideways.
    const onGrid = { x: GRID_STEP * 4, y: GRID_STEP * 2 };
    const moved = applyCommands(placed, [planMove(placed, "second", onGrid, GRID_STEP)]).design;

    expect(moved.layout?.second).toMatchObject(onGrid);
  });

  it("never leaves the ladder, so two people at different steps agree", () => {
    // Each step divides the next, so a coordinate produced at 96 is a valid
    // coordinate at 12. A free numeric field would let 50 and 48 fight forever.
    SNAP_STEPS.forEach((step) => {
      const moved = applyCommands(placed, [
        planMove(placed, "second", { x: 517.3, y: -213.8 }, step),
      ]).design;

      const hint = moved.layout?.second;
      expect(hint && isSnapped(hint, FINEST_STEP)).toBe(true);
    });
  });

  it("writes a plain zero rather than a negative one", () => {
    // `Math.round(-0.41) * 12` is -0, YAML emits `-0`, and `Object.is` says
    // that is not `0`. A node dragged just left of the origin would otherwise
    // write a coordinate that compares unequal to the one just right of it.
    const moved = applyCommands(placed, [
      planMove(placed, "second", { x: -5, y: -5 }, FINEST_STEP),
    ]).design;

    expect(Object.is(moved.layout?.second?.x, 0)).toBe(true);
    expect(Object.is(moved.layout?.second?.y, 0)).toBe(true);
  });

  it("snaps a negative coordinate the same way, which `Math.round` does not for .5", () => {
    // Left of the origin is ordinary — the board has no bounds. The x sits
    // exactly halfway between two cells, and the rule only has to be
    // consistent: `Math.round` breaks a tie toward positive infinity, so it
    // lands on the cell nearer zero.
    const halfway = -GRID_STEP * 2.5;
    const moved = applyCommands(placed, [
      planMove(placed, "second", { x: halfway, y: -GRID_STEP * 4 }, GRID_STEP),
    ]).design;

    expect(moved.layout?.second).toEqual({ x: -GRID_STEP * 2, y: -GRID_STEP * 4 });
  });
});

/**
 * One frame of a drag, with no canvas, no store and no pointer.
 *
 * This is what extracting `drag-nodes.ts` from `viewport-controls.ts` bought:
 * the interesting part of a drag is which frames produce a command and which do
 * not, and that was previously only reachable through a real pointer gesture.
 *
 * The travel arithmetic moved to `carry-nodes.ts` on 2026-09-08, so it is tested
 * there — a landing map arrives here already decided, and what is left is which
 * of those landings is worth a command.
 */
describe("what one frame of a drag produces", () => {
  const dragging = dragTarget(design({ ...FLAT, second: { x: 0, y: 0 } }));
  const landing = (entries: Record<string, { x: number; y: number }>) =>
    new Map(Object.entries(entries));

  it("nothing at all for a card already where it is being put", () => {
    // The common case mid-cell: `buildLandingPositions` returns the same position it read,
    // and a command that moves a node nowhere is an undo entry for nothing.
    expect(
      nodeDragCommands(
        dragging,
        landing({ second: { x: 0, y: 0 } }),
        GRID_STEP,
        COMPONENT_REGISTRY,
      ),
    ).toEqual([]);
  });

  it("a move for a card whose landing is somewhere else", () => {
    const [move] = nodeDragCommands(
      dragging,
      landing({ second: { x: GRID_STEP, y: 0 } }),
      GRID_STEP,
      COMPONENT_REGISTRY,
    );

    expect(move).toEqual({ op: "move", nodeId: "second", to: { x: GRID_STEP, y: 0 } });
  });

  it("moves the whole selection together, or none of it", () => {
    // `buildLandingPositions` lands every card or none, so the rigidity is upstream — what
    // this pins is that nothing here splits a landing back up.
    const both = dragTarget(
      design({ ...FLAT, second: { x: 0, y: 0 }, third: { x: GRID_STEP * 4, y: GRID_STEP * 2 } }),
    );
    const still = { second: { x: 0, y: 0 }, third: { x: GRID_STEP * 4, y: GRID_STEP * 2 } };
    const over = {
      second: { x: GRID_STEP, y: 0 },
      third: { x: GRID_STEP * 5, y: GRID_STEP * 2 },
    };

    expect(nodeDragCommands(both, landing(still), GRID_STEP, COMPONENT_REGISTRY)).toHaveLength(0);
    expect(nodeDragCommands(both, landing(over), GRID_STEP, COMPONENT_REGISTRY)).toHaveLength(2);
  });

  it("skips a node it has no position for rather than inventing one", () => {
    expect(
      nodeDragCommands(
        dragging,
        landing({ nobody: { x: GRID_STEP * 2, y: 0 } }),
        GRID_STEP,
        COMPONENT_REGISTRY,
      ),
    ).toEqual([]);
  });
});
