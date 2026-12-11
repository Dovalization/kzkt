import { COLUMN_GAP, ROW_GAP } from "@/board/auto-layout";
import { findCrowdings } from "@/board/clearance";
import { buildEdgeAttachments, hasDeclaredBends } from "@/board/edge-anchors";
import { buildEdgePath } from "@/board/edge-geometry";
import { snapUp } from "@/board/grid";
import { resolvePositions } from "@/board/layout";
import { getExtentSize } from "@/board/node-frame";
import { getCardBounds } from "@/board/node-geometry";

import type { SnapStep } from "@/board/grid";
import type { EdgeSide } from "@/board/picking";
import type { Point, WorldRect } from "@/board/projection";
import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

type ComponentMap = ReadonlyMap<string, ComponentDefinition>;

/**
 * Where a node grown off one side of a card would go.
 *
 * **A port dot does two things, and this is the second one.** Dragging from it
 * puts an edge in the air and you say what it reaches; CLICKING it says the same
 * thing about a node that does not exist yet, and the direction you clicked is
 * where it belongs. Adding a connected node is then two clicks — the dot, then a
 * component — where it was arm, choose, aim.
 *
 * The aiming is what this removes, and it was a job with no judgement in it: a
 * node hung off this one belongs beside it at the pitch everything else uses.
 *
 * ── Where this came from ─────────────────────────────────────
 *
 * draw.io's `HoverIcons` puts four triangles outside a hovered shape that do
 * exactly this. They were built here as a fifth mark on the card and then folded
 * into the port dots instead, which is strictly better: the dot was already the
 * place you start a connection, so "click it instead of dragging it" adds a
 * gesture rather than a thing to look at. Their arrows also drag, to aim at an
 * existing node — which is what the dot's drag already was.
 *
 * What is NOT borrowed is what the new node is. draw.io clones the source
 * shape's style, which works when a shape is a rectangle and not when it is a
 * typed component: an App Server whose click mints another App Server is rarely
 * what anybody meant. So the click settles everything except the component, and
 * the palette answers that — ranked by the same port's `accepts` a drag uses.
 */

/**
 * How far a grown node sits from the one it came from.
 *
 * **The gaps `buildLayeredLayout` arranges with, and now actually read from it.** The claim was
 * always that a board built entirely of clicks is already in the shape an arrange would
 * produce rather than one it would immediately move — and it was true across and false
 * down, because this restated the numbers rather than reading them: a CARD plus a gap
 * where the layout reserves what a node DRAWS plus the same gap. The two disagreed by the
 * name above a card and the marks below it, so a grown node overlapped its neighbour's
 * click region by 31 units while the docstring said otherwise.
 *
 * **Rounded UP to the snap step**, because nothing on this path snaps. A drop carries the
 * pointer's own position, which is already on the grid; this one is computed, and
 * `addNode` writes what it is given. It is the same `snapUp` the layout applies to a
 * separation, which is what makes the two the same number at every step — and
 * `grow-node.test.ts` asserts that against the layout itself rather than against a
 * formula, so the next drift shows up as a failing test rather than a docstring.
 */
const getPitchAt = (step: SnapStep): { across: number; down: number } => {
  const extent = getExtentSize();

  return {
    across: snapUp(extent.width + COLUMN_GAP, step),
    down: snapUp(extent.height + ROW_GAP, step),
  };
};

/** The id a grown card is judged under, before it has one. See `findCrowdings`. */
const GROWN = "__grown__";

const overlaps = (one: WorldRect, other: WorldRect): boolean =>
  one.minX < other.maxX && one.maxX > other.minX && one.minY < other.maxY && one.maxY > other.minY;

/**
 * The runs a FIXED edge occupies, as rectangles that may be flat.
 *
 * **Fixed, and only fixed.** A bend somebody placed is a statement the board
 * promised to keep, where a corridor the router chose is one it will choose
 * again the moment the board changes — so letting a generated corridor refuse a
 * card would be an automatic answer vetoing a human one. `isFixed` in
 * `edge-anchors.ts` is the same partition the router itself claims lanes in:
 * declared waypoints, or nothing.
 *
 * **The whole drawn path, not just the declared points.** The waypoints are the
 * promise; the runs that REACH them are forced by it, and they are where the
 * defect was — a card grown off a bottom port landed on the vertical run
 * descending to the first waypoint, so the line went under a card nobody drew
 * through. Testing the declared points alone refuses nothing on this corpus,
 * because a waypoint sits in the gap between two rows by construction.
 */
const buildDeclaredRuns = (design: Design, components: ComponentMap): WorldRect[] => {
  const bent = design.edges.filter((edge) => hasDeclaredBends(design.routes?.[edge.id]));
  if (bent.length === 0) return [];

  const anchors = buildEdgeAttachments(design, components);

  return bent.flatMap((edge) => {
    const attachment = anchors.get(edge.id);
    if (!attachment) return [];

    const path = buildEdgePath(attachment.from, attachment.to, attachment);

    return path.slice(1).map((point, index) => {
      const previous = path[index] as Point;
      return {
        minX: Math.min(previous.x, point.x),
        maxX: Math.max(previous.x, point.x),
        minY: Math.min(previous.y, point.y),
        maxY: Math.max(previous.y, point.y),
      };
    });
  });
};

/**
 * The free spot one side of a card, or nothing when something is already there.
 *
 * **Nothing means the caller asks where instead**, which is what keeps a dot
 * from having two different-looking outcomes: a click always opens the palette,
 * and all a blocked direction costs is that you place the answer yourself. It is
 * draw.io's `checkCollisions` with somewhere to fall back to — they hide the
 * arrow, which they can afford because the arrow is the only thing that mark
 * does, and this dot has a drag to get on with.
 *
 * It does not hunt for a free spot nearby. A click named a direction, and
 * landing a node somewhere other than the direction named would be worse than
 * asking.
 *
 * Every card is tested including the one being grown from, with no exception for
 * itself: the pitch clears a whole card on both axes. `grow-node.test.ts`
 * asserts that gap rather than an exception, because the gap is the property
 * that makes an exception unnecessary — shrink the pitch and the test says so.
 *
 * **A declared route is an occupant too, and a generated one is not.** Growing
 * onto the run of a bend somebody placed drew the line under the new card: both
 * rules did what they say, and the result was a line through a card nobody drew
 * through. `declaredRuns` says what counts. The refusal is hard rather than a
 * tie-break because there is somewhere to fall back to — nothing means the
 * palette asks where — and a soft cost has the failure mode the router's own
 * placement search already hit, where on a dense board nothing is clear and the
 * tie-break stops meaning anything.
 */
export const getLandingSpot = (
  design: Design,
  components: ComponentMap,
  nodeId: string,
  side: EdgeSide,
  step: SnapStep,
): Point | undefined => {
  const positions = resolvePositions(design);
  const at = positions.get(nodeId);
  if (!at) return undefined;

  const pitch = getPitchAt(step);

  // World +y is UP — `projection.ts` maps it to `centerY - …` — so the side
  // called "top" is the one with the GREATER y.
  const offset: Point =
    side === "right"
      ? { x: pitch.across, y: 0 }
      : side === "left"
        ? { x: -pitch.across, y: 0 }
        : side === "top"
          ? { x: 0, y: pitch.down }
          : { x: 0, y: -pitch.down };

  const lands = { x: at.x + offset.x, y: at.y + offset.y };

  /*
   * The SAME rule the palette drop is judged by (49.6), rather than a second
   * opinion about what "occupied" means.
   *
   * It used to test card against card here. `findCrowdings` tests the DRAWN extent
   * and a margin, which is stricter — at the pitch this gesture uses, one card's
   * marks already sat on the card below. Two tests for one question is how they
   * drift, and this one had already drifted from the layout's: 48.3 measured
   * card against extent as identical at pitch 199 and dropped the change, which
   * was true of the pitch and not of the rule.
   *
   * A grown card has no origin, so the rule judges it absolutely — nothing to
   * grandfather, because it has never occupied anything.
   */
  const isCrowded = findCrowdings(positions, new Map([[GROWN, lands]])).length > 0;
  const isOverAFixedRun = buildDeclaredRuns(design, components).some((run) =>
    overlaps(run, getCardBounds(lands)),
  );

  return isCrowded || isOverAFixedRun ? undefined : lands;
};
