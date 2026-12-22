import { getNode } from "kzkt/design/lookup";

import { getRouteForNewEdge } from "@/board/release-route";

import type { Design, Edge, EdgeSide } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Drawing an edge between two cards that already exist.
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
   * threw the place away, which is the same gap `releaseEdgeEnd` had.
   */
  to: {
    node: string;
    port: string | undefined;
    side: EdgeSide | undefined;
    slot: number | undefined;
  };
  /** The component being connected FROM. A queue or a stream decides `mode` — `getNewEdgeMode`. */
  source: ComponentDefinition | undefined;
  /** The component being connected TO, which decides `mode` everywhere else. */
  target: ComponentDefinition | undefined;
}

/**
 * Whether a component hands its work over rather than waiting for it: a queue or a stream. An
 * edge out of one is its consumer's pull, and the buffer does not wait on it. A69.
 */
/** What a pull asked for: its two ends, before the board names their components and the edge. */
export type ConnectionEnds = Pick<Connection, "from" | "to">;

/** The edge that already calls `toNodeId` from `fromNodeId`, in that direction. */
export const findEdgeBetween = (
  design: Pick<Design, "edges">,
  fromNodeId: string,
  toNodeId: string,
): Edge | undefined =>
  design.edges.find((edge) => edge.from.nodeId === fromNodeId && edge.to.nodeId === toNodeId);

export const handsOver = (component: ComponentDefinition | undefined): boolean =>
  component?.archetype === "queue" || component?.archetype === "stream";

/**
 * The mode a new edge starts with.
 *
 * An edge out of a queue or a stream starts async, because the buffer does not wait on its
 * consumer. Everywhere else the target decides with `inboundEdgeMode`, which is why an edge into
 * a queue is async whoever draws it. A target that declares nothing is called synchronously.
 */
export const getNewEdgeMode = (
  source: ComponentDefinition | undefined,
  target: ComponentDefinition | undefined,
): Edge["mode"] => (handsOver(source) ? "async" : (target?.inboundEdgeMode ?? "sync"));

/**
 * The edge a connection adds, before anything is said about its route.
 *
 * Exported because the caller has to put it into a provisional design to find
 * out which sides the router gives it, and building the same edge twice is how
 * the two drift.
 */
export const buildConnectedEdge = ({ edgeId, from, to, source, target }: Connection): Edge => ({
  id: edgeId,
  from: { nodeId: from.node, ...(from.port ? { port: from.port } : {}) },
  to: { nodeId: to.node, ...(to.port ? { port: to.port } : {}) },
  mode: getNewEdgeMode(source, target),
  fanout: 1,
});

/**
 * A new edge, and the route it is born with.
 *
 * ADR-039's sentence, applied to both ends through `getRouteAfterRelease`. The end that was
 * released is the user's when it landed on a dot and the board's when it landed on a
 * face. The end the drag started from is the board's — the side it was PULLED from is
 * not a decision, which 51.2 measured (a top or bottom pull loses its side on 80% of
 * the drops a hand can make) — and the board chooses it with the far end already
 * settled, so the two ends agree with each other.
 */
export function planConnect(
  connection: Connection,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): Command[] {
  const { edgeId, to } = connection;
  const edge = buildConnectedEdge(connection);
  const route = getRouteForNewEdge(design, components, edge, {
    ...(to.side === undefined ? {} : { side: to.side }),
    ...(to.slot === undefined ? {} : { slot: to.slot }),
  });

  return [
    { op: "addEdge", edge },
    ...(route ? [{ op: "setEdgeRoute" as const, edgeId, route }] : []),
  ];
}

/** `planConnect` for two ends, with the components that the design gives their nodes. */
export function planConnectEnds(
  ends: ConnectionEnds,
  edgeId: string,
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): Command[] {
  const source = getNode(design, ends.from.node);
  const target = getNode(design, ends.to.node);
  const connection: Connection = {
    ...ends,
    edgeId,
    source: source && components.get(source.componentId),
    target: target && components.get(target.componentId),
  };
  return planConnect(connection, design, components);
}
