import { describe, expect, it } from "vitest";

import { GRID_STEP } from "@/board/grid";
import { createProjector, DEFAULT_CAMERA } from "@/board/projection";
import { getVisibleRect } from "@/render/board-layer";

const SCREEN = { width: 1900, height: 940 };

/**
 * The grid used to be a fixed 5,200 × 3,300 world rectangle, which was right
 * under a pitched camera and became a visible defect under this one: at the
 * minimum zoom the screen sees about 7,600 units across, so the field's own
 * edge sat on screen with bare background past it. It read as the grid being
 * culled.
 *
 * So the property under test is coverage, at both ends of the zoom range —
 * there is no fixed extent left to be wrong, but there is an unprojection that
 * could be, and it is the kind of thing that only shows up at one zoom.
 */
describe("the visible rect", () => {
  const cornersOf = (screen: { width: number; height: number }) => [
    { x: 0, y: 0 },
    { x: screen.width, y: 0 },
    { x: 0, y: screen.height },
    { x: screen.width, y: screen.height },
  ];

  it.each([0.25, 1, 4])("covers every screen corner at zoom %s", (zoom) => {
    const projector = createProjector({ ...DEFAULT_CAMERA, zoom }, SCREEN);
    const rect = getVisibleRect(projector, SCREEN);
    expect(rect).not.toBeNull();
    if (!rect) return;

    cornersOf(SCREEN).forEach((corner) => {
      const world = projector.unproject(corner);
      expect(world).not.toBeNull();
      if (!world) return;

      expect(world.x).toBeGreaterThanOrEqual(rect.minX);
      expect(world.x).toBeLessThanOrEqual(rect.maxX);
      expect(world.y).toBeGreaterThanOrEqual(rect.minY);
      expect(world.y).toBeLessThanOrEqual(rect.maxY);
    });
  });

  it("is centred on the focus, so the falloff has the screen centre to fade from", () => {
    // The old rect reached 700 units toward the viewer and 2,600 away, which
    // square-on is simply off-centre. The falloff measures from the focus, so a
    // lopsided rect would put its bright point off the middle of the screen.
    const camera = { focusX: 300, focusY: -1200, zoom: 0.8 };
    const rect = getVisibleRect(createProjector(camera, SCREEN), SCREEN);
    expect(rect).not.toBeNull();
    if (!rect) return;

    expect((rect.minX + rect.maxX) / 2).toBeCloseTo(camera.focusX, 6);
    expect((rect.minY + rect.maxY) / 2).toBeCloseTo(camera.focusY, 6);
  });

  it("grows as you zoom out, and by the ratio of the zoom", () => {
    const widthAt = (zoom: number) => {
      const rect = getVisibleRect(createProjector({ ...DEFAULT_CAMERA, zoom }, SCREEN), SCREEN);
      return rect ? rect.maxX - rect.minX : 0;
    };

    // Margin aside, halving the zoom doubles what you can see. This is the whole
    // reason the minor step has to fade: its screen spacing is `GRID_STEP * zoom`.
    //
    // The margin is one step on each side, derived rather than written down —
    // it was the literal `96` and silently became wrong when the grid halved.
    const margin = GRID_STEP * 2;
    expect(widthAt(0.5) - margin).toBeCloseTo((widthAt(1) - margin) * 2, 6);
  });
});
