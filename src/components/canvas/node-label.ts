import { edgeById, nodeById } from "kzkt/design/lookup";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * What to call a node on screen: its own label, then what the registry calls
 * it, and only then a truncated id.
 *
 * Nodes are unlabelled until someone renames one, so the registry name is what
 * a panel shows most of the time and the id is a last resort — "4badaa52 ·
 * +99.9% errors" names nothing a reader can find on the board.
 *
 * The registry arrives as an argument rather than being imported, the same way
 * it does for `solve`, `ruleContext` and `findIntegrityProblems`. Anything
 * naming nodes can then be driven from a fixture.
 */
export const nodeLabel = (
  nodeId: string,
  // `nodes` rather than the whole `Design`, because that is all this reads and
  // the wider type forced callers to subscribe to the whole document to name
  // one node — a re-render of the frame on every drag, for a string that
  // changes only when a node is added, removed or renamed.
  design: Pick<Design, "nodes">,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const node = nodeById(design, nodeId);
  if (node?.label) return node.label;

  return components.get(node?.component ?? "")?.name ?? nodeId.slice(0, 8);
};

/**
 * What to call an edge on screen — "A → B" through `nodeLabel` at both ends,
 * the same fallback chain for each. Third occurrence rather than a fourth:
 * `edge-panel.tsx`'s own header and `design-diff.tsx`'s `describeChanges` each
 * built this inline before this existed; both now call this instead.
 */
export const edgeLabel = (
  edgeId: string,
  design: Pick<Design, "nodes" | "edges">,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const edge = edgeById(design, edgeId);
  if (!edge) return edgeId.slice(0, 8);

  return `${nodeLabel(edge.from.node, design, components)} → ${nodeLabel(edge.to.node, design, components)}`;
};
