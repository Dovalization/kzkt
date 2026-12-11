import type { NodeInstance } from "./design";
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

/**
 * The change of a node to a different component, as one command.
 *
 * `setComponent` cannot remove the settings that the new component does not
 * declare, because the reducer never reads the registry. This function reads
 * it, so the caller dispatches one command and one undo reverts it.
 *
 * A setting stays only when the new component declares the same key with the
 * same kind. A provenance entry goes with its setting, and `unsetParam` removes
 * an entry that has no value.
 */
export const toComponentChange = (node: NodeInstance, next: ComponentDefinition): Command => {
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
  const removals: Command[] = [...settings]
    .filter((key) => !isKept(key))
    .map((key) => ({ op: "unsetParam", nodeId: node.id, key }));
  const change: Command = { op: "setComponent", nodeId: node.id, component: next.id };

  if (removals.length === 0) return change;

  return {
    op: "batch",
    label: `changed ${node.id} to ${next.id}`,
    commands: [...removals, change],
  };
};
