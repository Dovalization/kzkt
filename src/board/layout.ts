import { LABEL_HEIGHT, nodeBounds, type WorldRect } from "./node-geometry";

import type { Point } from "./projection";
import type { Design, NodeInstance } from "@/engine/schema";

/**
 * A position for every node, because `design.layout` is sparse and drawing is
 * not.
 *
 * Sparseness is right for storage — a design with no layout at all is still a
 * valid, simulable design, which is the property that lets a second renderer
 * keep its own hints. It is wrong for a renderer, which needs a total function
 * or it silently drops nodes. Both the renderer and hit-testing go through
 * here, so they cannot disagree about where something is; a picker and a
 * painter with different fallbacks is a bug you chase with a mouse.
 */

const FALLBACK_SPACING = 240;

/**
 * Where an unpositioned node goes. A safety net rather than a layout engine:
 * commands that add nodes carry a position, and the one that does not — the
 * seed design — sets its own. Index-based, so adding a node ahead of another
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
 * Every node, placed — the form to reach for when walking the design.
 *
 * `resolvePositions` below answers the other question, "where is THIS id", and
 * its `Map.get` returns `Point | undefined` because that is what maps do. Three
 * callers were iterating `design.nodes` and then looking each one up, so each
 * carried a guard against an absence this function's own construction rules
 * out. Pairing them up front deletes the lookup and the guard together.
 */
export function placedNodes(design: Pick<Design, "nodes" | "layout">): PlacedNode[] {
  return design.nodes.map((node, index) => ({
    node,
    position: design.layout?.[node.id] ?? fallbackPosition(index),
  }));
}

/**
 * Positions by node id, for looking up something that may not be there — an
 * edge endpoint, a node named by a gesture that has since been deleted.
 */
export function resolvePositions(design: Design): Map<string, Point> {
  return new Map(placedNodes(design).map(({ node, position }) => [node.id, position]));
}

/** The face plus the label above it, which is what a viewer actually sees. */
const labelledBounds = (position: Point): WorldRect => {
  const face = nodeBounds(position);
  return { ...face, minY: face.minY - LABEL_HEIGHT };
};

/**
 * Everything the design occupies, label included.
 *
 * For framing a design that arrives already built — a scenario's starter, a
 * share link, a design opened from an account — where the default camera is a
 * guess about content nobody has seen yet. A board authored in the app never
 * needs this: it grows a node at a time under a camera the user put where they
 * wanted it, and refitting on every insertion would take that away.
 *
 * `LABEL_HEIGHT` counts because the label sits ABOVE the face and is the first
 * thing clipped, which reads as a bug rather than as tight framing.
 */
export function designBounds(design: Pick<Design, "nodes" | "layout">): WorldRect | null {
  const [first, ...rest] = placedNodes(design);
  if (!first) return null;

  return rest.reduce<WorldRect>((bounds, { position }) => {
    const node = labelledBounds(position);

    return {
      minX: Math.min(bounds.minX, node.minX),
      maxX: Math.max(bounds.maxX, node.maxX),
      minY: Math.min(bounds.minY, node.minY),
      maxY: Math.max(bounds.maxY, node.maxY),
    };
  }, labelledBounds(first.position));
}
