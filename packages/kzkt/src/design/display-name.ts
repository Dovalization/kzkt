import { getEdge, getNode } from "./lookup";

import type { ComponentDefinition } from "../registry/component";
import type { Design, Edge } from "./design";

/**
 * What to call a node on screen: its own label, then what the registry calls
 * it, and only then a truncated id.
 *
 * Nodes are unlabelled until someone renames one, so the registry name is what
 * a panel shows most of the time and the id is a last resort — "4badaa52 ·
 * +99.9% errors" names nothing a user can find on the board.
 *
 * The registry arrives as an argument rather than being imported, the same way
 * it does for `solve`, `buildRuleContext` and `findIntegrityProblems`. Anything
 * naming nodes can then be driven from a fixture.
 */
export const getNodeDisplayName = (
  nodeId: string,
  // `nodes` rather than the whole `Design`, because that is all this reads and
  // the wider type forced callers to subscribe to the whole document to name
  // one node — a re-render of the frame on every drag, for a string that
  // changes only when a node is added, removed or renamed.
  design: Pick<Design, "nodes">,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const node = getNode(design, nodeId);
  if (node?.label) return node.label;

  return components.get(node?.componentId ?? "")?.title ?? nodeId.slice(0, 8);
};

/** A request class as an edge's display name needs it: the id that `carries` names, and its title. */
export interface RequestClassTitle {
  id: string;
  label: string;
}

/**
 * What tells an edge from another with the same ends in the same direction, and what that is.
 * The inspector's header shows the kind as a tag of its own, so it leaves out a qualifier whose
 * basis is the kind.
 */
export interface EdgeQualifier {
  /** "Orders", "Async", or "1 of 2". */
  text: string;
  basis: "carries" | "kind" | "position";
}

/**
 * What an edge is called: its two ends, and what tells it from another edge with the same ends.
 *
 * An edge is its connection, so its ends name it. Its `label` is text that the board draws beside
 * it, and it never names the edge.
 */
export interface EdgeDisplayName {
  /** "Checkout API → Orders". */
  ends: string;
  /** Absent with no other edge from the same node to the same node. */
  qualifier?: EdgeQualifier;
}

const EDGE_KIND_TITLE = { sync: "Sync", async: "Async", awaited: "Awaited" } as const;

export type EdgeKind = keyof typeof EDGE_KIND_TITLE;

export const getEdgeKind = (edge: Pick<Edge, "mode" | "awaited">): EdgeKind =>
  edge.mode === "async" && edge.awaited === true ? "awaited" : edge.mode;

export const getEdgeKindTitle = (edge: Pick<Edge, "mode" | "awaited">): string =>
  EDGE_KIND_TITLE[getEdgeKind(edge)];

/** The ids that an edge carries, sorted, where an absent `carries` is every class. */
const toCarriedKey = (edge: Edge, requestClasses: readonly RequestClassTitle[]): string =>
  JSON.stringify(
    [...(edge.carries ?? requestClasses.map((requestClass) => requestClass.id))].sort(),
  );

const describeCarried = (edge: Edge, requestClasses: readonly RequestClassTitle[]): string => {
  if (edge.carries === undefined && requestClasses.length === 0) return "every class";

  const ids = edge.carries ?? requestClasses.map((requestClass) => requestClass.id);
  if (ids.length === 0) return "no class";
  return ids
    .map((id) => requestClasses.find((requestClass) => requestClass.id === id)?.label ?? id)
    .join(", ");
};

/**
 * Edges with the same ends in the same direction are told apart by what each carries. Where two
 * carry the same, by their kind. Where that is the same too, by their place in the document
 * among the edges that nothing else tells apart.
 */
const buildEdgeQualifier = (
  edge: Edge,
  parallelEdges: readonly Edge[],
  requestClasses: readonly RequestClassTitle[],
): EdgeQualifier => {
  const carriedKey = toCarriedKey(edge, requestClasses);
  const sameCarried = parallelEdges.filter(
    (other) => toCarriedKey(other, requestClasses) === carriedKey,
  );
  if (sameCarried.length === 1) {
    return { text: describeCarried(edge, requestClasses), basis: "carries" };
  }

  const kind = getEdgeKind(edge);
  const sameKind = sameCarried.filter((other) => getEdgeKind(other) === kind);
  if (sameKind.length === 1) return { text: EDGE_KIND_TITLE[kind], basis: "kind" };

  const position = sameKind.findIndex((other) => other.id === edge.id) + 1;
  return { text: `${String(position)} of ${String(sameKind.length)}`, basis: "position" };
};

export const buildEdgeDisplayName = (
  edge: Edge,
  edges: readonly Edge[],
  nameNode: (nodeId: string) => string,
  requestClasses: readonly RequestClassTitle[],
): EdgeDisplayName => {
  const ends = `${nameNode(edge.from.nodeId)} → ${nameNode(edge.to.nodeId)}`;
  const parallelEdges = edges.filter(
    (other) => other.from.nodeId === edge.from.nodeId && other.to.nodeId === edge.to.nodeId,
  );
  if (parallelEdges.length < 2) return { ends };

  return { ends, qualifier: buildEdgeQualifier(edge, parallelEdges, requestClasses) };
};

/** The display name as one line of plain text, for a sentence, a toast or a history entry. */
export const formatEdgeDisplayName = ({ ends, qualifier }: EdgeDisplayName): string =>
  qualifier === undefined ? ends : `${ends} · ${qualifier.text}`;

export const getEdgeDisplayNameParts = (
  edgeId: string,
  design: Pick<Design, "nodes" | "edges">,
  components: ReadonlyMap<string, ComponentDefinition>,
  requestClasses: readonly RequestClassTitle[],
): EdgeDisplayName | undefined => {
  const edge = getEdge(design, edgeId);
  if (!edge) return undefined;

  return buildEdgeDisplayName(
    edge,
    design.edges,
    (nodeId) => getNodeDisplayName(nodeId, design, components),
    requestClasses,
  );
};

/** What to call an edge on screen, or a short id for an edge that the design does not hold. */
export const getEdgeDisplayName = (
  edgeId: string,
  design: Pick<Design, "nodes" | "edges">,
  components: ReadonlyMap<string, ComponentDefinition>,
  requestClasses: readonly RequestClassTitle[],
): string => {
  const parts = getEdgeDisplayNameParts(edgeId, design, components, requestClasses);
  return parts ? formatEdgeDisplayName(parts) : edgeId.slice(0, 8);
};
