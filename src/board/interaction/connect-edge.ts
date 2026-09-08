import type { EdgeSide } from "@/board/picking";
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
  from: { node: string; port: string };
  /** Where it was released: a card, and a side only when the release was on a dot. */
  to: { node: string; port: string | undefined; side: EdgeSide | undefined };
  /** The component being connected TO, which is the one that decides `mode`. */
  target: ComponentDefinition | undefined;
}

/**
 * The release decides, and only for the end it lands on.
 *
 * **A dot pins that end; a face pins nothing.** The card draws a dot per slot
 * while an edge is in the air, so letting go on one is something somebody did on
 * purpose — a new edge released on the top of a card that sits to the right was
 * drawn arriving at the top, and a dot the release will not honour is an
 * affordance with nothing to check it. The face is the larger target and means
 * the opposite: connect these two, the board chooses where.
 *
 * **The side pulled FROM is not pinned, and that is the change.** It used to be,
 * unconditionally, on every edge dragged out of a port. The reasoning was that
 * the side you pull from is the one part of the gesture that was a decision —
 * true in isolation, and it left a hand-built board with a pin on nearly every
 * edge, put there by people drawing a connection rather than aiming one. From
 * then on `facing` was inert for those ends and the sides stopped following the
 * cards. Measured against pinning both ends and neither, half-pinning was
 * dominated on both counts at once. `scope-edge-placement.md` §3.
 *
 * The grow paths in `place-node.ts` keep their pin, and the difference is that
 * the target does not exist yet: pulling from a dot is the only side anybody
 * states there, where here both cards are already on the board and the release
 * is a second chance to say it.
 */
export function connectCommands({ edgeId, from, to, target }: Connection): Command[] {
  const added: Command = {
    op: "addEdge",
    edge: {
      id: edgeId,
      from: { node: from.node, port: from.port },
      to: { node: to.node, ...(to.port ? { port: to.port } : {}) },
      mode: target?.inboundEdgeMode ?? "sync",
      fanout: 1,
    },
  };

  return to.side
    ? [added, { op: "setEdgeRoute", edgeId, route: { to: { side: to.side } } }]
    : [added];
}
