import {
  buildCandidatePortPoints,
  buildCandidatePorts,
  collectPinnedPorts,
} from "@/board/edge-slots";

import type { BoardViewState } from "./board-view-state";
import type { RenderableNode } from "./graph-layer";
import type { EdgeEndpoint } from "@/board/edge-geometry";
import type { Point } from "@/board/projection";
import type { EdgeSide } from "kzkt/design/design";

/** What the candidate ports read from the frame's state. */
export type PortCandidateState = Pick<
  BoardViewState,
  "design" | "pending" | "isHoldingSomething" | "candidateNode" | "phantom"
>;

/**
 * Which sides a node offers a drag from. Lazy per node: only an
 * addressed card draws them, and on a board of twenty nodes that is one.
 */
export const buildPortCandidates = (
  state: PortCandidateState,
  byId: ReadonlyMap<string, RenderableNode>,
  nodeId: string,
): { side: EdgeSide; point: Point }[] => {
  /*
   * The design AS IT IS, never the one the drag would leave.
   *
   * `buildCandidatePortPoints` already models the arrangement after one more edge —
   * one slot per edge on the side, plus one for the edge being added — so
   * handing it `provisional`, where the pending edge is already an edge,
   * counts that edge twice. On a card with one edge on its left it drew
   * three dots at −18 / 0 / +18 while the edges themselves attached at
   * −12 / +12, so the highlighted dot sat between the two the line could
   * actually land on and a third stood for an edge nobody was adding.
   *
   * The current design gives −12 / +12: the same points the provisional design's
   * edges attach at, and the same point `pickAt` resolves. All four agree
   * again — the dots, the drawn edges, the line's end, and the drop.
   */
  const design = state.design;
  if (!design) return [];

  const getEndpoint = (id: string): EdgeEndpoint | undefined => {
    const renderable = byId.get(id);
    return renderable
      ? { position: renderable.position, component: renderable.component }
      : undefined;
  };

  /*
   * The ports the card WOULD have while an edge is in the air — see
   * `buildCandidatePortPoints`. `pickAt` reads the same condition, which is what keeps
   * the dot the eye sees and the target the pointer takes one set.
   */
  const position = byId.get(nodeId)?.position;
  /*
   * The card the drag came OUT of always offers, however far the pointer
   * has gone.
   *
   * `offersPorts` is a proximity gate and the right one for every other
   * card — it is what stopped the board painting dots on all of them at
   * once. The source is not another card: it is holding one end of the line
   * on screen, and the dot that end left from vanishing the moment you drag
   * clear of it leaves the line coming out of nothing.
   */
  const isSource = state.pending?.fromNode === nodeId;

  /*
   * The SOURCE card draws the one port its line leaves from, and no others.
   *
   * It drew its whole row, which offered the user nineteen ports on a choice they
   * had already made — the drag started at a port, and this gesture cannot move it.
   * What the dot is for is that the line has something to come out of, which one dot
   * does.
   */
  if (state.isHoldingSomething && position && isSource) {
    const from = state.pending?.fixedEndPoint;
    if (!from) return [];

    // The nearest port to where the line actually leaves, rather than an exact match:
    // `fixedEndPoint` is captured at the grab and the ports are computed, and asking for
    // equality between the two would drop the dot on a rounding difference.
    const nearest = buildCandidatePortPoints(getEndpoint, nodeId).reduce<
      { side: EdgeSide; point: Point; slot: number } | undefined
    >((closest, dot) => {
      const getDistanceToPointer = (at: Point) => Math.hypot(at.x - from.x, at.y - from.y);
      return closest && getDistanceToPointer(closest.point) <= getDistanceToPointer(dot.point)
        ? closest
        : dot;
    }, undefined);

    return nearest ? [nearest] : [];
  }

  const withheld = collectPinnedPorts(design, nodeId, state.pending?.heldEdge);
  return state.isHoldingSomething && position && state.candidateNode === nodeId
    ? // The pointer, so only the side being aimed at offers its ports.
      buildCandidatePortPoints(getEndpoint, nodeId, state.phantom, withheld)
    : state.isHoldingSomething
      ? []
      : buildCandidatePorts(getEndpoint, nodeId);
};
