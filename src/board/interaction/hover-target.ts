import { edgeAnchors, edgeApexPoint, edgeMarkBounds } from "@/board/edge-geometry";
import { resolvePositions } from "@/board/layout";
import { statusBadgeGroupBounds } from "@/board/node-frame";
import { type BoardShowing, type Hit, pickAt, screenRectFrom } from "@/board/picking";
import { type Point, type Projector } from "@/board/projection";
import { edgeById, nodeById } from "@/design/lookup";

import type { Hovered } from "@/board/hovered";
import type { WorldRect } from "@/board/node-geometry";
import type { Design } from "@/design/design";
import type { ComponentDef } from "@/registry/component";

/**
 * A hit, turned into hover state — which means resolving where the thing IS.
 *
 * Split out of `viewport-controls` at the 500-line budget, and the seam is a
 * real one rather than a size convenience. Everything left in that file turns
 * pointer events into gestures, selection and commands; this answers one
 * question with no side effects at all, and the marks that need a rectangle are
 * the only reason it needs a projector.
 *
 * ── Why the rectangle is computed HERE ───────────────────────
 *
 * Two marks raise a tooltip — a node's status badge and an edge's finding disc
 * — and both are drawn in Pixi, so neither has a DOM element to anchor to. The
 * answer is a virtual anchor over the mark's own screen box, and the box has to
 * be measured somewhere that holds the camera and the hit at the same moment.
 * That is here. Doing it in React instead would put a projector in a component,
 * and a component that holds a projector re-renders on every pan — the exact
 * cost that got the per-node HTML overlay deleted. `CLAUDE.md` records the test
 * an HTML overlay has to pass; a snapshotted screen rect is what passes it.
 *
 * The MARK's box rather than the pointer's position, in both cases. Anchoring
 * to the pointer was tried and is wrong: entering a disc from the left and from
 * the right put the same tooltip in two different places, which reads as jitter
 * rather than as pointing at anything.
 */

/** The endpoints an edge is drawn between, or nothing if either end is missing. */
const spanOf = (
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
  edgeId: string,
): [Point, Point] | undefined => {
  const edge = edgeById(design, edgeId);
  if (!edge) return undefined;

  const positions = resolvePositions(design);

  return edgeAnchors(edge, (nodeId) => {
    const position = positions.get(nodeId);
    if (!position) return undefined;

    const node = nodeById(design, nodeId);
    return { position, component: node ? components.get(node.component) : undefined };
  });
};

/**
 * A world box as a screen rect, falling back to a zero-size rect at the pointer.
 *
 * The fallback is for a mark whose subject vanished between the pick and this
 * line — a node deleted under the pointer. A tooltip at the pointer is a worse
 * anchor than one on the mark and a better outcome than none.
 */
const projectedRect = (projector: Projector, world: WorldRect | undefined, point: Point) =>
  world
    ? screenRectFrom(
        projector.project({ x: world.minX, y: world.maxY }),
        projector.project({ x: world.maxX, y: world.minY }),
      )
    : screenRectFrom(point, point);

/**
 * What the pointer is over, or nothing.
 *
 * A port or a stepper resolves to its node: hovering is about which THING you
 * are addressing, and the parts of a face are not separately hoverable — they
 * are what the node reveals once you are on it. A MARK does not resolve to its
 * subject, because a mark is the thing you are pointing at and it has something
 * of its own to say.
 */
export const hoveredAt = (
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
  projector: Projector,
  point: Point,
  showing: BoardShowing,
): Hovered | undefined => {
  const hit = pickAt(design, components, projector, point, showing);
  // `Hovered` has no group arm yet — a group's bare region has nothing of its
  // own to show, the same reading an empty patch of board gets.
  if (!hit || hit.kind === "group") return undefined;

  return resolve(hit, design, components, projector, point, showing);
};

const resolve = (
  // Never a group — `hoveredAt` filters that arm out before calling this.
  hit: Exclude<Hit, { kind: "group" }>,
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
  projector: Projector,
  point: Point,
  showing: BoardShowing,
): Hovered => {
  if (hit.kind === "edge") {
    const span = spanOf(design, components, hit.edgeId);
    // The apex, projected — a POINT rather than a box, matching the fallback
    // `projectedRect` takes for a vanished subject. There is no drawn box to
    // measure here the way a badge or a disc has one; the apex is the point on
    // the curve every edge already has a name for (`edgeMarkCentre` starts its
    // row there too), and it is what keeps the tooltip still while the pointer
    // moves along the line.
    const anchor = span ? projector.project(edgeApexPoint(...span)) : point;
    return { kind: "edge", id: hit.edgeId, screen: screenRectFrom(anchor, anchor) };
  }

  if (hit.kind === "edgeBadge") {
    const span = spanOf(design, components, hit.edgeId);
    // The slot, from the same list the hit test indexed. Re-deriving the order
    // here would be the second assembly of a packed row that has to match.
    const slot = (showing.edgeMarks?.get(hit.edgeId) ?? []).indexOf(hit.mark);

    return {
      kind: "edgeBadge",
      id: hit.edgeId,
      mark: hit.mark,
      screen: projectedRect(projector, span && edgeMarkBounds(...span, Math.max(0, slot)), point),
    };
  }

  if (hit.kind === "badge") {
    const at = resolvePositions(design).get(hit.nodeId);
    // The whole run's box, so the tooltip sits under the group it names rather
    // than under whichever disc the pointer happened to enter.
    const sizes = showing.marks?.get(hit.nodeId) ?? [];

    return {
      kind: "badge",
      id: hit.nodeId,
      index: hit.index,
      screen: projectedRect(projector, at && statusBadgeGroupBounds(at, sizes, hit.index), point),
    };
  }

  return { kind: "node", id: hit.nodeId };
};
