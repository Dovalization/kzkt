import type { Edge, EdgePatch, NodeInstance } from "./design";
import type { Command } from "./history";
import type { ComponentDefinition, Param } from "kzkt/registry/component";

/** The fields of a node that are not settings, and so belong to no component. */
const NODE_FIELDS = new Set(["componentId", "replicas"]);

const VALUE_TYPE: Record<Param["kind"], string> = {
  number: "number",
  boolean: "boolean",
  enum: "string",
  text: "string",
};

/** The port that an end names at this node, where the new component has no such port. */
const isPortLost = (
  end: Edge["from"],
  node: NodeInstance,
  ports: readonly { key: string }[] = [],
): boolean =>
  end.nodeId === node.id && end.port !== undefined && !ports.some(({ key }) => key === end.port);

/** Takes the names of the ports away that the new component does not have. The board then chooses. */
const listPortRemovals = (
  node: NodeInstance,
  next: ComponentDefinition,
  edges: readonly Edge[],
): Command[] =>
  edges.flatMap((edge) => {
    const patch: EdgePatch = {
      ...(isPortLost(edge.from, node, next.ports.out) && { from: { nodeId: node.id } }),
      ...(isPortLost(edge.to, node, next.ports.in) && { to: { nodeId: node.id } }),
    };
    if (Object.keys(patch).length === 0) return [];

    // The edge joins the same two nodes, so what its ends rest on stays.
    const kept = edge.provenance && { provenance: edge.provenance };
    return [{ op: "patchEdge", edgeId: edge.id, patch: { ...patch, ...kept } }];
  });

/**
 * The change of a node to a different component, as one command. `edges` are the ones of the design.
 *
 * `setComponent` cannot remove the settings that the new component does not
 * declare, because the reducer never reads the registry. This function reads
 * it, so the caller dispatches one command and one undo reverts it.
 *
 * A setting stays only when the new component declares the same key with the
 * same kind. A provenance entry goes with its setting, and `unsetParam` removes
 * an entry that has no value. An edge keeps the name of a port only when the new
 * component has that port on the same side: `kzkt check` refuses any other name.
 */
export const toComponentChange = (
  node: NodeInstance,
  next: ComponentDefinition,
  edges: readonly Edge[],
): Command => {
  const kindByKey = new Map(next.params.map((param) => [param.key, param.kind]));
  const isKept = (key: string): boolean => {
    const kind = kindByKey.get(key);
    if (kind === undefined) return false;

    const value = node.params?.[key];
    return value === undefined || typeof value === VALUE_TYPE[kind];
  };

  const settings = new Set([
    ...Object.keys(node.params ?? {}),
    ...Object.keys(node.provenance ?? {}).filter((field) => !NODE_FIELDS.has(field)),
  ]);
  const settingRemovals: Command[] = [...settings]
    .filter((key) => !isKept(key))
    .map((key) => ({ op: "unsetParam", nodeId: node.id, key }));
  const removals = [...settingRemovals, ...listPortRemovals(node, next, edges)];
  const change: Command = { op: "setComponent", nodeId: node.id, component: next.id };

  if (removals.length === 0) return change;

  return {
    op: "batch",
    label: `changed ${node.id} to ${next.id}`,
    commands: [...removals, change],
  };
};
