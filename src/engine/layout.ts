import type { Point } from "./projection";
import type { NodeInstance, Scene } from "./schema";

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

/** A node paired with where it sits. Every node has one; that is the point. */
export interface PlacedNode {
  node: NodeInstance;
  position: Point;
}

/**
 * Every node, placed — the form to reach for when walking the scene.
 *
 * `resolvePositions` below answers the other question, "where is THIS id", and
 * its `Map.get` returns `Point | undefined` because that is what maps do. Three
 * callers were iterating `scene.nodes` and then looking each one up, so each
 * carried a guard against an absence this function's own construction rules
 * out. Pairing them up front deletes the lookup and the guard together.
 */
export function placedNodes(scene: Pick<Scene, "nodes" | "layout">): PlacedNode[] {
  return scene.nodes.map((node, index) => ({
    node,
    position: scene.layout?.[node.id] ?? fallbackPosition(index),
  }));
}

/**
 * Positions by node id, for looking up something that may not be there — an
 * edge endpoint, a node named by a gesture that has since been deleted.
 */
export function resolvePositions(scene: Scene): Map<string, Point> {
  return new Map(placedNodes(scene).map(({ node, position }) => [node.id, position]));
}
