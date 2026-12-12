import { buildEdgeAttachments } from "@/board/edge-attachments";

import type { Design, Edge, EdgeRoute, EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * What a release writes, decided once.
 *
 * **Every drop goes through here, and the preview calls the same function**, so the
 * line a user watches while an end is in the air is the line the release leaves. Two
 * implementations of "what does this drop mean" disagreed at both ends: a new edge
 * pulled from a top dot was previewed leaving by the top and landed leaving by the
 * facing side, and picking up one end moved the OTHER end's port in the preview and
 * back again on release. P2 and P10 in `scope-edge-model.md`.
 *
 * The rule is ADR-039's sentence. A dot names a port, and that end is the user's:
 * `{ side, slot }`. A face hands the end to the board, which chooses a side from where
 * the other card sits and writes it down: `{ side }`. The other end is not touched,
 * port and all. A bend the user dragged stays.
 */
export interface Landing {
  /** The edge as it will exist once the drop lands — its nodes, not its route. */
  edge: Edge;
  /** The end that was released. */
  end: "from" | "to";
  /**
   * What the end landed on. A dot names both a side and a port; a face names neither,
   * and the board chooses. A side without a port is the board's end at a side somebody
   * stated — the splice, which knows which way the wire was flowing.
   */
  onto: { side?: EdgeSide; slot?: number };
}

const isSameEnd = (one: EdgeRoute["from"], other: EdgeRoute["from"]): boolean =>
  one?.side === other?.side && one?.slot === other?.slot;

const isSamePoints = (
  one: readonly { x: number; y: number }[],
  other: readonly { x: number; y: number }[],
) =>
  one.length === other.length &&
  one.every((point, index) => point.x === other[index]?.x && point.y === other[index]?.y);

/** Whether two routes say the same thing: the same sides, the same ports, the same bends. */
export const isSameRoute = (one: EdgeRoute, other: EdgeRoute): boolean =>
  isSameEnd(one.from, other.from) &&
  isSameEnd(one.to, other.to) &&
  isSamePoints(one.waypoints ?? [], other.waypoints ?? []);

/** The design with this edge in place and the landed end left to the router. */
const withProvisionalRoute = (design: Design, edge: Edge, route: EdgeRoute): Design => {
  const isKnown = design.edges.some((each) => each.id === edge.id);
  const routes = { ...design.routes };
  if (route.from === undefined && route.to === undefined && route.waypoints === undefined) {
    delete routes[edge.id];
  } else {
    routes[edge.id] = route;
  }

  return {
    ...design,
    edges: isKnown
      ? design.edges.map((each) => (each.id === edge.id ? edge : each))
      : [...design.edges, edge],
    ...(Object.keys(routes).length > 0 ? { routes } : {}),
  };
};

/**
 * The route the edge carries after the landing, or nothing when the drop changed nothing.
 *
 * Nothing rather than the unchanged route, so an abandoned gesture writes nothing — an
 * end dropped back on the port it came from leaves the document as it found it.
 */
export const getRouteAfterRelease = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  { edge, end, onto }: Landing,
): EdgeRoute | undefined => {
  const current: EdgeRoute = { ...design.routes?.[edge.id] };
  const floated: EdgeRoute = { ...current };
  delete floated[end];

  const landed: EdgeRoute[typeof end] = (() => {
    if (onto.side !== undefined) {
      return onto.slot === undefined ? { side: onto.side } : { side: onto.side, slot: onto.slot };
    }

    const attachment = buildEdgeAttachments(
      withProvisionalRoute(design, edge, floated),
      components,
    ).get(edge.id);
    if (!attachment) return undefined;

    return { side: end === "from" ? attachment.fromSide : attachment.toSide };
  })();

  const next: EdgeRoute = { ...floated, ...(landed ? { [end]: landed } : {}) };

  return isSameRoute(current, next) ? undefined : next;
};

/**
 * The route a NEW edge is born with: the released end first, then the source end.
 *
 * The end the drag started from is the board's — the side it was PULLED from is not a
 * decision, which 51.2 measured: a top or bottom pull loses its side on 80% of the drops
 * a hand can make. The board chooses it with the far end already settled, so the two
 * ends agree with each other. `planConnect` writes this and the preview draws it.
 */
export const getRouteForNewEdge = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  edge: Edge,
  onto: Landing["onto"],
): EdgeRoute | undefined => {
  const arriving = getRouteAfterRelease(design, components, { edge, end: "to", onto });
  const withArriving: Design = {
    ...design,
    edges: [...design.edges.filter((each) => each.id !== edge.id), edge],
    routes: { ...design.routes, [edge.id]: arriving ?? {} },
  };

  return (
    getRouteAfterRelease(withArriving, components, { edge, end: "from", onto: {} }) ?? arriving
  );
};
