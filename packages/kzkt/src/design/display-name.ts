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

/**
 * What an edge is called: its two ends, and what tells it from another edge with the same ends.
 *
 * An edge is its connection, so its ends name it. Its `label` is text that the board draws
 * beside it, and it joins the name only where another edge joins the same ends in the same
 * direction.
 */
export interface EdgeDisplayName {
  /** "Checkout API → Orders". */
  ends: string;
  /** "· reads" from the label, or "(2 of 2)" in document order. Absent with no other edge to tell apart. */
  qualifier?: string;
}

export const buildEdgeDisplayName = (
  edge: Edge,
  edges: Design["edges"],
  nameNode: (nodeId: string) => string,
): EdgeDisplayName => {
  const ends = `${nameNode(edge.from.nodeId)} → ${nameNode(edge.to.nodeId)}`;
  const parallelEdges = edges.filter(
    (other) => other.from.nodeId === edge.from.nodeId && other.to.nodeId === edge.to.nodeId,
  );
  if (parallelEdges.length < 2) return { ends };
  if (edge.label !== undefined) return { ends, qualifier: `· ${edge.label}` };

  const position = parallelEdges.findIndex((other) => other.id === edge.id) + 1;
  return { ends, qualifier: `(${String(position)} of ${String(parallelEdges.length)})` };
};

/** The display name as one line of plain text, for a sentence, a toast or a history entry. */
export const formatEdgeDisplayName = ({ ends, qualifier }: EdgeDisplayName): string =>
  qualifier === undefined ? ends : `${ends} ${qualifier}`;

export const getEdgeDisplayNameParts = (
  edgeId: string,
  design: Pick<Design, "nodes" | "edges">,
  components: ReadonlyMap<string, ComponentDefinition>,
): EdgeDisplayName | undefined => {
  const edge = getEdge(design, edgeId);
  if (!edge) return undefined;

  return buildEdgeDisplayName(edge, design.edges, (nodeId) =>
    getNodeDisplayName(nodeId, design, components),
  );
};

/** What to call an edge on screen, or a short id for an edge that the design does not hold. */
export const getEdgeDisplayName = (
  edgeId: string,
  design: Pick<Design, "nodes" | "edges">,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const parts = getEdgeDisplayNameParts(edgeId, design, components);
  return parts ? formatEdgeDisplayName(parts) : edgeId.slice(0, 8);
};
