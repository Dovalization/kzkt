import { applyCommand } from "kzkt/design/commands";
import { describe, expect, it } from "vitest";

import { dragTarget, nodeDragCommands } from "@/board/interaction/drag-nodes";
import { NUDGE } from "@/board/interaction/keyboard-controls";
import { createProjector, DEFAULT_CAMERA } from "@/board/projection";

import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * Nudging, which is a drag with a delta of exactly one grid cell.
 *
 * The keys themselves are `window` plumbing and the suite runs with no DOM, so
 * the decisions are pure and tested here while the wiring is not — the same
 * split `keyboard-deletion.test.ts` makes, and for the same reason: what can go
 * wrong is the arithmetic and the snapping, not the listener.
 *
 * The nudge and the drag share `nodeDragCommands` deliberately. A node pushed
 * with the arrows and one dragged to the same place must land on coordinates
 * that agree, and two implementations of "move by a delta, snapped" is how they
 * stop agreeing.
 */

const GRID = 24;

const design = (): Design => ({
  schema: "sdc/design@1",
  title: "Nudges",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "db", component: "storage.sql", replicas: 1 },
  ],
  edges: [],
  layout: { api: { x: 96, y: 48 }, db: { x: 240, y: 48 } },
});

const nudge = (nodeIds: string[], step: { x: number; y: number }, from = design()) =>
  nodeDragCommands(dragTarget(from), nodeIds, { x: step.x * GRID, y: step.y * GRID }, GRID);

/** The one command a nudge of one node produces, or a failure that names itself. */
const onlyCommand = (commands: readonly Command[]): Command => {
  const [command] = commands;
  if (!command) throw new Error("a nudge of one node should produce one command");
  return command;
};

/** The delta a key names, or a failure that names itself. */
const forKey = (key: string): { x: number; y: number } => {
  const step = NUDGE[key];
  if (!step) throw new Error(`${key} should name a direction`);
  return step;
};

describe("nudging a selection", () => {
  it("moves one node by exactly one grid step", () => {
    const after = applyCommand(design(), onlyCommand(nudge(["api"], { x: 1, y: 0 }))).design;

    expect(after.layout?.api).toMatchObject({ x: 96 + GRID, y: 48 });
  });

  it("moves every selected node by the same delta", () => {
    const commands = nudge(["api", "db"], { x: 0, y: -1 });
    const after = commands.reduce(
      (document, command) => applyCommand(document, command).design,
      design(),
    );

    expect(after.layout?.api).toMatchObject({ x: 96, y: 48 - GRID });
    expect(after.layout?.db).toMatchObject({ x: 240, y: 48 - GRID });
  });

  it("names nothing for a selection that is empty", () => {
    expect(nudge([], { x: 1, y: 0 })).toEqual([]);
  });

  it("lands where a drag of the same delta lands", () => {
    // The claim the shared function exists for. A node pushed by the arrows and
    // one dragged to the same place must not end up a fraction of a cell apart.
    const pushed = applyCommand(design(), onlyCommand(nudge(["api"], { x: 2, y: 3 }))).design;
    const dragged = applyCommand(
      design(),
      onlyCommand(
        nodeDragCommands(dragTarget(design()), ["api"], { x: 2 * GRID, y: 3 * GRID }, GRID),
      ),
    ).design;

    expect(pushed.layout?.api).toEqual(dragged.layout?.api);
  });

  it("keeps the position on the grid when the design's own is not", () => {
    // A design authored off-grid is legal — `layout` is a sidecar anybody can
    // write — and a nudge snaps rather than carrying the offset along forever.
    const offGrid = { ...design(), layout: { api: { x: 100, y: 50 } } };
    const after = applyCommand(
      offGrid,
      onlyCommand(nudge(["api"], { x: 1, y: 0 }, offGrid)),
    ).design;

    expect(after.layout?.api?.x).toBe(120);
    expect(after.layout?.api?.y).toBe(48);
  });
});

describe("which way an arrow points", () => {
  /*
   * The one thing a delta test cannot catch, and the one that shipped broken:
   * the sign. `projection.ts` maps world `y` to `centerY - …`, so the board's
   * axis runs the maths way and a screen-space habit writes both keys inverted.
   *
   * Asserted through the PROJECTOR rather than against a constant, so it stays
   * true if the camera's convention ever changes — what is being pinned is that
   * pressing up moves the node up the screen, not that a number is positive.
   */
  const projector = createProjector(DEFAULT_CAMERA, { width: 800, height: 600 });
  const screenY = (delta: { x: number; y: number }) =>
    projector.project({ x: delta.x * GRID, y: delta.y * GRID }).y;

  it("sends a node up the screen for ArrowUp", () => {
    expect(screenY(forKey("ArrowUp"))).toBeLessThan(screenY({ x: 0, y: 0 }));
  });

  it("sends a node down the screen for ArrowDown", () => {
    expect(screenY(forKey("ArrowDown"))).toBeGreaterThan(screenY({ x: 0, y: 0 }));
  });

  it("sends a node right for ArrowRight, and left for ArrowLeft", () => {
    const screenX = (delta: { x: number; y: number }) =>
      projector.project({ x: delta.x * GRID, y: delta.y * GRID }).x;

    expect(screenX(forKey("ArrowRight"))).toBeGreaterThan(screenX({ x: 0, y: 0 }));
    expect(screenX(forKey("ArrowLeft"))).toBeLessThan(screenX({ x: 0, y: 0 }));
  });
});
