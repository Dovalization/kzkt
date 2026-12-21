import { getEdge, getNode } from "./lookup";

import type { ComponentDefinition } from "../registry/component";
import type { Design } from "./design";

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

/** What to call an edge on screen: "A → B", with `getNodeDisplayName` at both ends. */
export const getEdgeDisplayName = (
  edgeId: string,
  design: Pick<Design, "nodes" | "edges">,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const edge = getEdge(design, edgeId);
  if (!edge) return edgeId.slice(0, 8);

  return `${getNodeDisplayName(edge.from.nodeId, design, components)} → ${getNodeDisplayName(edge.to.nodeId, design, components)}`;
};
