import type { EdgeSide } from "@/board/picking";
import type { Edge } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Drawing an edge between two cards that already exist.
 *
 * A plain function over its inputs for the reason `place-node.ts` is one: what
 * matters is which commands the gesture produces, and that is answerable
 * without a canvas, a store or a pointer. It was an inline closure in
 * `viewport-controls.ts`, which has no test file of its own — so the rule below,
 * the most-cited finding in the edge audit, sat on the one write site nothing
 * could regress-test.
 */

export interface Connection {
  edgeId: string;
  /**
   * The port the edge was pulled from. Its geometric SIDE is not here, because
   * it is not part of what the gesture asked for — see below. `port` is the
   * component's own out port, which a card draws on every side it offers.
   */
  from: { node: string; port: string | undefined };
  /**
   * Where it was released: a card, and a side and port only when the release was on a dot.
   *
   * `slot` says WHICH port on that side. A card draws its ports while a line is in the
   * air, so landing on one names a place — and until 2026-09-09 this kept the side and
   * threw the place away, which is the same gap `finishEdgeEnd` had.
   */
  to: {
    node: string;
    port: string | undefined;
    side: EdgeSide | undefined;
    slot: number | undefined;
  };
  /** The component being connected TO, which is the one that decides `mode`. */
  target: ComponentDefinition | undefined;
}

/**
 * The sides the router gives the new edge once it exists.
 *
 * A second argument rather than a field on `Connection`, because it is not part
 * of what the gesture asked for — it is what the board answers afterwards.
 */
export interface SettledSides {
  from: EdgeSide;
  to: EdgeSide;
}

/**
 * The edge a connection adds, before anything is said about its route.
 *
 * Exported because the caller has to put it into a provisional design to find
 * out which sides the router gives it, and building the same edge twice is how
 * the two drift.
 */
export const connectedEdge = ({ edgeId, from, to, target }: Connection): Edge => ({
  id: edgeId,
  from: { node: from.node, ...(from.port ? { port: from.port } : {}) },
  to: { node: to.node, ...(to.port ? { port: to.port } : {}) },
  mode: target?.inboundEdgeMode ?? "sync",
  fanout: 1,
});

/**
 * The edge default is FIXED, at the sides the router would have given it anyway.
 *
 * **The default is inverted, as of 2026-09-08, and draw.io is the precedent.**
 * There a connection dropped on a shape's connection point is FIXED and one
 * dropped on the shape is FLOATING, and most connections end up fixed — which
 * is why they can afford to show the distinction only on a selected edge. Here
 * every edge floated, so a board re-routed itself whenever a neighbour moved,
 * and the reader had no way to ask which lines would hold.
 *
 * Measured on the one hand-built board in the repository, sweeping every node
 * across a full pitch on both axes: all-floating flips a side 16 times and
 * all-fixed flips none, while the worst card cutting during a drag goes DOWN,
 * 576 to 516. Fixed wins on both counts at once. The authored starters say the
 * opposite about cutting — 18% worse — and they are the wrong instrument, which
 * `scope-edge-placement.md` says of itself: "every board a person draws has one
 * on nearly every edge."
 *
 * **This does not reverse 51.2's evidence, it sidesteps it.** What 51.2 removed
 * was a fixed side on the side you PULLED from, chosen before the drop point was known
 * — so a right-hand pull dropped to the left kept a side that disagreed with the
 * geometry, on 80% of the drops a hand could make. These sides are read AFTER
 * the release, off the resolved layout, so they agree with what the board draws
 * by construction. The rule 51.2 established still holds too: a release on a dot
 * is a statement, and it wins over the router's own pick for that end.
 *
 * **What it costs, and the audit already named it.** Nothing ages a fixed side out. A
 * side chosen while the target was to the left is still honoured after the
 * target is dragged to the right, and today the only repairs are a context-menu
 * row and an arrange. That was a footnote while one edge in thirty carried a
 * fixed side; every edge carries one now.
 */
export function connectCommands(connection: Connection, settled: SettledSides): Command[] {
  const { edgeId, to } = connection;

  return [
    { op: "addEdge", edge: connectedEdge(connection) },
    {
      op: "setEdgeRoute",
      edgeId,
      // A dot the reader let go on beats the router's pick for that end.
      route: {
        from: { side: settled.from },
        to: {
          side: to.side ?? settled.to,
          // Only where the release named one. A drop on a card's face means "this side",
          // and the router picks the port from where the far end sits.
          ...(to.slot === undefined ? {} : { slot: to.slot }),
        },
      },
    },
  ];
}
