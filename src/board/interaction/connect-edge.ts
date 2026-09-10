import { routeForNewEdge } from "@/board/release-route";

import type { EdgeSide } from "@/board/picking";
import type { Design, Edge } from "kzkt/design/design";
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
 * A new edge, and the route it is born with.
 *
 * ADR-039's sentence, applied to both ends through `routeAfterRelease`. The end that was
 * released is the reader's when it landed on a dot and the board's when it landed on a
 * face. The end the drag started from is the board's — the side it was PULLED from is
 * not a decision, which 51.2 measured (a top or bottom pull loses its side on 80% of
 * the drops a hand can make) — and the board chooses it with the far end already
 * settled, so the two ends agree with each other.
 *
 * **The board writes its own picks down.** Nothing ages them out except a move of the
 * card they sit on. Measured on the one hand-built board here, all-floating flips a
 * side 16 times over a sweep and all-written flips none, while card cutting during a
 * drag goes DOWN, 576 to 516. `scope-board-ux.md` §4.
 */
export function connectCommands(
  connection: Connection,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): Command[] {
  const { edgeId, to } = connection;
  const edge = connectedEdge(connection);
  const route = routeForNewEdge(design, components, edge, {
    ...(to.side === undefined ? {} : { side: to.side }),
    ...(to.slot === undefined ? {} : { slot: to.slot }),
  });

  return [
    { op: "addEdge", edge },
    ...(route ? [{ op: "setEdgeRoute" as const, edgeId, route }] : []),
  ];
}
