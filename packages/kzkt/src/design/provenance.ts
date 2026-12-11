import type { Edge, EdgePatch, NodeInstance } from "./design";
import type { Command } from "./history";
import type { Provenance } from "kzkt/primitives";

/** `undefined` once no entry is left, because the format writes no key for no entries. */
export const withoutEntries = (
  provenance: Provenance | undefined,
  fields: readonly string[],
): Provenance | undefined => {
  const kept = Object.entries(provenance ?? {}).filter(([field]) => !fields.includes(field));
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
};

export const withoutFieldProvenance = (node: NodeInstance, field: string): NodeInstance => {
  if (node.provenance?.[field] === undefined) return node;

  const kept = withoutEntries(node.provenance, [field]);
  const { provenance, ...unmarked } = node;
  return kept === undefined ? unmarked : { ...node, provenance: kept };
};

/** `inverse`, then the entry that the edit removed from `field`. ADR-040 */
export const withProvenanceRestore = (
  node: NodeInstance,
  field: string,
  inverse: Command,
): Command => {
  const source = node.provenance?.[field]?.source;
  if (source === undefined) return inverse;

  return {
    op: "batch",
    label: `restored ${node.id} ${field}`,
    commands: [inverse, { op: "setProvenance", nodeId: node.id, field, source }],
  };
};

/**
 * The patch, and the removal of the entry of each field that it names. A patch
 * that names `provenance` states the entries, so it stays as it is — which is
 * what lets the inverse put them back. ADR-040
 */
export const buildProvenanceClearingPatch = (edge: Edge, patch: EdgePatch): EdgePatch => {
  if ("provenance" in patch || edge.provenance === undefined) return patch;

  const kept = withoutEntries(edge.provenance, Object.keys(patch));
  const isKeepingEachEntry =
    kept !== undefined && Object.keys(kept).length === Object.keys(edge.provenance).length;

  return isKeepingEachEntry ? patch : { ...patch, provenance: kept };
};
