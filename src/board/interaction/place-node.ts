import { applyCommands } from "kzkt/design/commands";

import { withSpliceRoom } from "@/board/clearance";
import { getNewEdgeMode, handsOver } from "@/board/interaction/connect-edge";
import { buildMoveDesign, planNodeMove } from "@/board/interaction/move-nodes";
import { resolvePositions } from "@/board/layout";
import { getRouteAfterRelease } from "@/board/release-route";

import type { SnapStep } from "@/board/grid";
import type { Point } from "@/board/projection";
import type { PlacementSource } from "@/board/store";
import type { Design, Edge, EdgeRoute, EdgeSide } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * Putting a held component down, and the edge that asked for it.
 *
 * A plain function over its inputs for the reason `move-nodes` is one: what
 * matters is which commands an insertion produces, and that is answerable
 * without a canvas, a store or a pointer. The ids are arguments rather than
 * minted here so the caller stays the only impure part.
 */

export interface Placement {
  component: ComponentDefinition;
  nodeId: string;
  edgeId: string;
  /** Where the click was, in world coordinates and already on the grid. */
  at: Point;
  /** The port the edge was pulled from, when the placement came from one. */
  from: PlacementSource | undefined;
  /** The component the edge was pulled from, which decides `mode` when it is a buffer. */
  source: ComponentDefinition | undefined;
  /** Where the source node sits, which is what the pulled side is measured against. */
  sourcePoint: Point | undefined;
}

/**
 * Whether the placement lies on the side the edge was pulled from.
 *
 * The pull is chosen BEFORE the drop point, so it is an instruction only while
 * the two agree. Pull right and drop to the LEFT and it is a change of mind:
 * fixing it there sends the route out past everything and back, which is what
 * this design's App Server did to its Object Store before the guard existed.
 *
 * Unlike a drop onto an EXISTING node, which fixes unconditionally — there the
 * target was already on the board when the side was chosen, so the pull really
 * is a chosen side, and its result is visible the moment the pointer lands.
 */
const agreesWithPull = (side: EdgeSide, source: Point, at: Point): boolean => {
  switch (side) {
    case "left":
      return at.x < source.x;
    case "right":
      return at.x > source.x;
    // World +y is up — `projection.ts` maps it to `centerY - …`.
    case "top":
      return at.y > source.y;
    case "bottom":
      return at.y < source.y;
  }
};

/**
 * One batch, so half an insertion is not a state anybody can reach and one
 * Cmd+Z takes both back.
 *
 * The edge keeps the side it was pulled from, but only while the placement is
 * on that side — see `agreesWithPull`.
 */
export function planPlaceNode({
  component,
  nodeId,
  edgeId,
  at,
  from,
  source,
  sourcePoint: sourcePoint,
}: Placement): Command[] {
  const inbound = component.ports.in?.[0]?.key;
  const isChosen =
    from && sourcePoint && !from.repoints && agreesWithPull(from.side, sourcePoint, at);

  const added: Command = {
    op: "addNode",
    node: { id: nodeId, componentId: component.id, replicas: 1 },
    layout: { x: at.x, y: at.y },
  };

  /*
   * An end that was already attached to something is MOVED, not minted.
   *
   * The held end takes the new node and the anchored end is untouched, so the
   * edge's mode, fan-out, retries and timeout all survive — which is the whole
   * reason somebody drags an end rather than deleting the edge and drawing
   * another. Which port depends on which end is held: dragging the `to` end
   * arrives at the new component, dragging the `from` end leaves by it.
   */
  if (from?.repoints) {
    const { edgeId: held, end } = from.repoints;
    const port = end === "to" ? inbound : component.ports.out?.[0]?.key;

    return [
      added,
      {
        op: "patchEdge",
        edgeId: held,
        patch: { [end]: { nodeId, ...(port ? { port } : {}) } },
      },
    ];
  }

  return [
    added,
    ...(from
      ? [
          {
            op: "addEdge" as const,
            edge: {
              id: edgeId,
              from: { nodeId: from.nodeId, ...(from.port ? { port: from.port } : {}) },
              to: { nodeId, ...(inbound ? { port: inbound } : {}) },
              mode: getNewEdgeMode(source, component),
              fanout: 1,
            },
          },
          ...(isChosen
            ? [{ op: "setEdgeRoute" as const, edgeId, route: { from: { side: from.side } } }]
            : []),
        ]
      : []),
  ];
}

/**
 * A component dropped ON an edge, spliced into it.
 *
 * `A → B` becomes `A → N → B`, which is the edit somebody makes constantly and
 * could only be spelled as delete, add, connect, connect. Borrowed from
 * Blender's node editor, where dragging a node over a link inserts it — see the
 * visual language, UI.
 *
 * ── Which half keeps the original edge ───────────────────────
 *
 * **The FIRST, and it keeps the original's id.** An `Edge` carries mostly the
 * CALLER's policy — its timeout, its attempts, its retry budget, its fan-out,
 * its share of the traffic — and the caller has not changed: `A` still makes a
 * call, it just reaches something else now. Moving those to the far half would
 * assert that `N` inherits how `A` was configured to treat `B`, which nobody
 * said.
 *
 * `mode` is the exception, because the ends decide it rather than the caller —
 * `getNewEdgeMode`. So the first half takes the mode its two ends give, `A` and
 * `N`. The second half keeps the mode the original had, which `B` had decided,
 * and `B` is still there — unless `N` is a queue or a stream, which hands work
 * over and does not wait for it. A69.
 *
 * The second half is otherwise a fresh edge with fresh defaults. Copying the
 * caller's timeout onto it would put a number on a call nobody has made yet.
 */
export interface Splice {
  component: ComponentDefinition;
  nodeId: string;
  edgeId: string;
  /** The id for the second half. Minted by the caller, like every other id here. */
  onwardId: string;
  /** The edge being split, as the document has it. */
  edge: Edge;
  /** The document, for the route the split edge already carries and the board's picks. */
  design: Design | undefined;
  /** The registry, which the board's picks are routed against. */
  components: ReadonlyMap<string, ComponentDefinition>;
  /** Where the click was, in world coordinates and already on the grid. */
  at: Point;
  /** The ladder the neighbours are pushed onto when they move apart. */
  step: SnapStep;
  /**
   * The sides the line should keep using, from the direction it was travelling
   * where it was dropped on — see `getFlowThrough`. Absent leaves both to the
   * router, which is right when the drop point tells us nothing.
   */
  through: { enters: EdgeSide; leaves: EdgeSide } | undefined;
}

export function planSpliceNode({
  component,
  nodeId,
  edgeId,
  onwardId,
  edge,
  design,
  components,
  at,
  step,
  through,
}: Splice): Command[] {
  const inbound = component.ports.in?.[0]?.key;
  const outbound = component.ports.out?.[0]?.key;
  const sourceNode = design?.nodes.find((node) => node.id === edge.from.nodeId);
  const source = sourceNode ? components.get(sourceNode.componentId) : undefined;

  /*
   * The two cards the line joins move apart, which is N4d and P1's only
   * exception. There is never a gap to find: fitting a third drawn extent
   * between two arranged cards needs one drawn extent and two margins where an
   * arranged board has one margin.
   *
   * In the same batch as the splice, so one Cmd+Z takes back the whole gesture
   * — a splice that could be half-undone would leave two cards pushed apart
   * around nothing.
   *
   * They move the way any card moves, so the board chooses its ends on them again,
   * and the two hops below are routed for where the cards land.
   */
  const room = design
    ? withSpliceRoom(resolvePositions(design), at, [edge.from.nodeId, edge.to.nodeId], step)
    : new Map<string, Point>();
  const madeRoom = design ? planNodeMove(buildMoveDesign(design), room, step, components) : [];

  const added: Command = {
    op: "addNode",
    node: { id: nodeId, componentId: component.id, replicas: 1 },
    layout: { x: at.x, y: at.y },
  };
  const patched: Command = {
    op: "patchEdge",
    edgeId,
    patch: {
      to: { nodeId: nodeId, ...(inbound ? { port: inbound } : {}) },
      mode: getNewEdgeMode(source, component),
    },
  };
  const onward: Edge = {
    id: onwardId,
    from: { nodeId: nodeId, ...(outbound ? { port: outbound } : {}) },
    to: edge.to,
    mode: handsOver(component) ? "async" : edge.mode,
    fanout: 1,
  };

  /*
   * The two hops' ends, from the one function every release asks.
   *
   * The near hop keeps `A`'s end and its bend goes: the route it shaped ended at `B`,
   * and this hop ends at `N`. The far hop keeps `B`'s end verbatim — a chosen port there is the
   * user's and `B` did not move. The two ends at `N` are the board's, at the sides the
   * wire was flowing through where it was dropped on, or chosen from the geometry when
   * the drop point said nothing. N3; ADR-039.
   */
  const routes = ((): Command[] => {
    if (!design) {
      return through
        ? [
            { op: "setEdgeRoute", edgeId, route: { to: { side: through.enters } } },
            { op: "setEdgeRoute", edgeId: onwardId, route: { from: { side: through.leaves } } },
          ]
        : [];
    }

    const spliced = applyCommands(design, [
      ...madeRoom,
      added,
      patched,
      { op: "addEdge", edge: onward },
    ]).design;
    const nearEdge = spliced.edges.find((each) => each.id === edgeId);
    if (!nearEdge) return [];

    const nearRoute: EdgeRoute = { ...design.routes?.[edgeId] };
    delete nearRoute.waypoints;
    const near = getRouteAfterRelease(
      { ...spliced, routes: { ...spliced.routes, [edgeId]: nearRoute } },
      components,
      { edge: nearEdge, end: "to", onto: through ? { side: through.enters } : {} },
    );
    const far = getRouteAfterRelease(
      {
        ...spliced,
        routes: {
          ...spliced.routes,
          ...(design.routes?.[edgeId]?.to ? { [onwardId]: { to: design.routes[edgeId].to } } : {}),
        },
      },
      components,
      { edge: onward, end: "from", onto: through ? { side: through.leaves } : {} },
    );

    return [
      ...(near ? [{ op: "setEdgeRoute" as const, edgeId, route: near }] : []),
      ...(far ? [{ op: "setEdgeRoute" as const, edgeId: onwardId, route: far }] : []),
    ];
  })();

  return [...madeRoom, added, patched, { op: "addEdge", edge: onward }, ...routes];
}
