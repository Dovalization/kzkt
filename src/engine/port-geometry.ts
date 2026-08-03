import { nodeBounds, type WorldRect } from "./node-geometry";

import type { Point } from "./projection";
import type { ComponentDef } from "./schema";

/**
 * Where a node's ports are, and how big a target each one is.
 *
 * Split from `node-geometry` when that file passed its line budget, and the seam
 * is a real one rather than a size convenience: everything left in there is about
 * how a card PRESENTS itself — a meter, a stepper, a label — while a port is part
 * of the GRAPH. Edges terminate on ports, `edge-geometry` reads them, and none of
 * it has anything to do with what the card looks like.
 *
 * Still derived from `nodeBounds`, because a port sits on the card's edge and
 * scales with it. That import is the whole of the dependency, and it runs one way.
 */

/**
 * Smaller than it was, because two ports on one edge have to clear each other. At
 * the old radius of 11 their discs overlapped.
 */
export const PORT_RADIUS = 8;

export interface PortAnchor {
  key: string;
  side: "in" | "out";
  point: Point;
}

/**
 * Inputs on the left edge, outputs on the right, spread evenly along it.
 *
 * Left to right because that is how a request path reads, and because
 * drag-from-output is the primary way nodes get added.
 */
export function portAnchors(position: Point, component: ComponentDef, scale = 1): PortAnchor[] {
  const bounds = nodeBounds(position, scale);
  const spread = (index: number, count: number) =>
    bounds.minY + ((index + 1) / (count + 1)) * (bounds.maxY - bounds.minY);

  const inputs = component.ports.in ?? [];
  const outputs = component.ports.out ?? [];

  return [
    ...inputs.map((port, index) => ({
      key: port.key,
      side: "in" as const,
      point: { x: bounds.minX, y: spread(index, inputs.length) },
    })),
    ...outputs.map((port, index) => ({
      key: port.key,
      side: "out" as const,
      point: { x: bounds.maxX, y: spread(index, outputs.length) },
    })),
  ];
}

/** A port's hit area, which is deliberately larger than the dot that marks it. */
export const portBounds = (anchor: PortAnchor, scale = 1): WorldRect => {
  const reach = PORT_RADIUS * 1.8 * scale;

  return {
    minX: anchor.point.x - reach,
    maxX: anchor.point.x + reach,
    minY: anchor.point.y - reach,
    maxY: anchor.point.y + reach,
  };
};
