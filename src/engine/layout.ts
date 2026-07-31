import type { Point } from "./projection";
import type { Scene } from "./schema";

/**
 * A position for every node, because `scene.layout` is sparse and drawing is
 * not.
 *
 * Sparseness is right for storage — a scene with no layout at all is still a
 * valid, simulable scene, which is the property that lets a second renderer
 * keep its own hints. It is wrong for a renderer, which needs a total function
 * or it silently drops nodes. Both the renderer and hit-testing go through
 * here, so they cannot disagree about where something is; a picker and a
 * painter with different fallbacks is a bug you chase with a mouse.
 */

const FALLBACK_SPACING = 240;

/**
 * Where an unpositioned node goes. A safety net rather than a layout engine:
 * commands that add nodes carry a position, and the one that does not — the
 * seed scene — sets its own. Index-based, so adding a node ahead of another
 * unpositioned one shifts it; acceptable for a case that should stay rare, and
 * visible enough to notice if it stops being rare.
 */
const fallbackPosition = (index: number): Point => ({ x: index * FALLBACK_SPACING, y: 0 });

export function resolvePositions(scene: Scene): Map<string, Point> {
  return new Map(
    scene.nodes.map((node, index) => [node.id, scene.layout?.[node.id] ?? fallbackPosition(index)]),
  );
}
