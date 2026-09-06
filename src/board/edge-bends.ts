import { keptWaypoints } from "@/board/edge-anchors";
import { ORTHOGONAL_STUB, step } from "@/board/edge-geometry";

import type { EdgeAttachment } from "@/board/edge-anchors";
import type { Point, Projector } from "@/board/projection";

/**
 * The runs of a drawn edge, as things to slide.
 *
 * **A segment moves along its own normal, and that is the whole interaction.**
 * The obvious alternative — a handle on each bend, dragged anywhere — was built
 * first and is wrong for an orthogonal route: `EdgeRoute.via` is a list of
 * points the line must PASS THROUGH, so a point dragged off the run it came
 * from makes the path detour to it and come straight back, drawing a spike.
 * That is not a mistake in the drag, it is what "go through here" means, and no
 * amount of tuning removes it.
 *
 * Sliding a run says the thing somebody actually means by moving a bend: this
 * stretch of line should be further over. It writes the two corners the run
 * needs, it cannot express a shape the router would not have drawn, and the
 * constraint is visible — a horizontal run only moves up and down.
 */

/** How big a segment handle is drawn, in screen pixels. Smaller than an end's. */
export const BEND_HANDLE_RADIUS = 4.5;

/**
 * How much room a run needs before it offers a handle, in screen pixels.
 *
 * Screen rather than world, because the handles are drawn at a fixed screen
 * size: a world threshold keeps offering one on a run that has shrunk to
 * nothing, and the marks then pile into each other as the board zooms out.
 * Eight radii is enough that two adjacent handles never touch.
 */
const HANDLE_CLEARANCE = BEND_HANDLE_RADIUS * 8;

/** What one corner of a slid run becomes, in the edge's declared `via`. */
export interface BendEnd {
  at: Point;
  /** The entry of `via` this corner writes. */
  index: number;
  /** Whether it replaces the entry there, or is inserted before it. */
  replaces: boolean;
}

export interface SegmentHandle {
  /** Where the handle is drawn: the middle of the run. */
  at: Point;
  /** Whether the run is horizontal, and so which coordinate a drag changes. */
  isHorizontal: boolean;
  /** Its two corners, in path order. */
  ends: [BendEnd, BendEnd];
}

/** A point moved onto a new line, across whichever axis its run does not use. */
const across = (point: Point, isHorizontal: boolean, coordinate: number): Point =>
  isHorizontal ? { x: point.x, y: coordinate } : { x: coordinate, y: point.y };

/**
 * Every run an edge offers to slide, in path order.
 *
 * The projector is for the clearance threshold and nothing else. Both the
 * renderer and the hit test call this, which is the point: a handle the pointer
 * can take and one the eye can see have to be the same set, and computing it
 * once is the only way to guarantee they are.
 */
export const segmentHandles = (
  attachment: EdgeAttachment,
  declared: readonly Point[],
  projector: Projector,
): SegmentHandle[] => {
  const leaving = step(
    attachment.from,
    attachment.fromSide,
    attachment.fromStub ?? ORTHOGONAL_STUB,
  );
  const arriving = step(attachment.to, attachment.toSide, attachment.toStub ?? ORTHOGONAL_STUB);

  /*
   * The path BEFORE `edgePath` dedupes it, which is the only version the index
   * arithmetic below survives.
   *
   * `throughWaypoints` emits a corner and then the waypoint itself for each one,
   * after `[from, leaving]` — so the k-th survivor sits at index `2k + 3`. That
   * holds exactly until a turn lands on a point already there and `dedupe` drops
   * it, which is the case its own docstring calls free ("a waypoint already on
   * the path costs nothing") and which would silently shift every handle after
   * it onto the wrong entry of `via`.
   *
   * Read off the shape rather than searched for by coordinate: two waypoints on
   * one line are indistinguishable by value, so a search would pick whichever
   * came first and write the drag into the wrong one. The duplicates dedupe
   * would have removed are zero-length runs here, and the clearance test
   * discards them for free.
   */
  const drawn = [attachment.from, leaving, ...(attachment.via ?? []), arriving, attachment.to];

  const surviving = keptWaypoints(
    declared,
    leaving,
    attachment.fromSide,
    arriving,
    attachment.toSide,
  );
  const declaredAt = new Map(surviving.map((index, order) => [2 * order + 3, index]));

  /*
   * A corner that is not a declared waypoint is INSERTED before the first
   * survivor further along the path, which is what keeps `via` in the order the
   * line walks it. A corner past every survivor appends.
   */
  const cornerAt = (index: number, point: Point): BendEnd => {
    const declaredIndex = declaredAt.get(index);
    if (declaredIndex !== undefined) return { at: point, index: declaredIndex, replaces: true };

    const before = surviving.filter((_, order) => 2 * order + 3 < index).length;
    return { at: point, index: surviving[before] ?? declared.length, replaces: false };
  };

  const runs = drawn.flatMap((point, index): { onScreen: number; handle: SegmentHandle }[] => {
    const next = drawn[index + 1];
    if (!next) return [];

    const [here, there] = [projector.project(point), projector.project(next)];
    const onScreen = Math.hypot(there.x - here.x, there.y - here.y);

    return [
      {
        onScreen,
        handle: {
          at: { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 },
          isHorizontal: Math.abs(next.x - point.x) >= Math.abs(next.y - point.y),
          ends: [cornerAt(index, point), cornerAt(index + 1, next)],
        },
      },
    ];
  });

  /*
   * Whichever runs have room — and if none does, the longest anyway.
   *
   * The fallback is what stops the mode being a dead end. Two cards side by side
   * are joined by runs that are all shorter than the clearance, so opening that
   * route offered nothing at all: the reader asks for the controls, the board
   * says nothing, and the only available reading is that the feature is broken.
   * One handle on the longest run is honest — it is the run with the most room,
   * even when that is not much — and it is never no answer.
   *
   * Every run that has room, uncapped.
   *
   * A cap was here and it was the wrong answer to the right complaint: a dozen
   * marks on one line reads as a control panel. What fixes that is not offering
   * fewer of them but not offering them at all until somebody asks — see
   * `editingRoute`. draw.io, Lucidchart and Visio all put a handle on every
   * segment and rely on selection to keep them away; Excalidraw goes further
   * and hides them behind a line-editing mode, which is the one this follows.
   *
   * A cap also had a cost worth stating: on a route with more runs than the
   * budget, some segments simply could not be moved, and nothing said so.
   */
  const roomy = runs.filter(({ onScreen }) => onScreen >= HANDLE_CLEARANCE);
  if (roomy.length > 0) return roomy.map(({ handle }) => handle);

  const longest = runs.reduce<(typeof runs)[number] | undefined>(
    (best, run) => (best && best.onScreen >= run.onScreen ? best : run),
    undefined,
  );

  return longest ? [longest.handle] : [];
};

/**
 * The edge's declared `via` with one run slid onto a new line.
 *
 * **The far corner is written first**, so the near one's index is still valid
 * when it lands: every write here is at or before the one after it in path
 * order, and an insert shifts everything from its own index on. Doing it the
 * other way round put the two corners in the wrong order the moment a run with
 * no declared corner at either end was moved.
 *
 * Returns where the two corners ended up as well as the array, because a drag
 * that has already written once must go on writing THOSE entries rather than
 * inserting a third and a fourth on the next frame.
 */
export const viaWithSegmentAt = (
  declared: readonly Point[],
  handle: SegmentHandle,
  coordinate: number,
): { via: Point[]; ends: [number, number] } => {
  const [first, second] = handle.ends;
  const via = [...declared];

  const place = (end: BendEnd): number => {
    const at = across(end.at, handle.isHorizontal, coordinate);
    if (end.replaces) via[end.index] = at;
    else via.splice(end.index, 0, at);
    return end.index;
  };

  const secondIndex = place(second);
  const firstIndex = place(first);

  return { via, ends: [firstIndex, first.replaces ? secondIndex : secondIndex + 1] };
};
