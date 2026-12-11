import { edgeById, groupById, nodeById } from "./lookup";

import type { Design, Edge, Group, NodeInstance } from "./design";
import type { DirtySet } from "./dirty-set";
import type { Command } from "./history";

/**
 * Both halves of one walk: a separate `dirtyFor` would traverse the command a
 * second time and have to be kept in agreement by hand, and the symptom of
 * drift — a stale screen — reads as a renderer bug rather than a reducer one.
 */
export interface CommandResult {
  design: Design;
  dirty: DirtySet;
  /**
   * The command that puts this one back, derived from `design` as it stood
   * BEFORE the command. Never consults the registry: an inverse that resolved a
   * default would make replay depend on the registry version.
   */
  inverse: Command;
}

export class CommandError extends Error {
  constructor(op: Command["op"], detail: string) {
    super(`${op}: ${detail}`);
    this.name = "CommandError";
  }
}

export type CommandWithOp<Op extends Command["op"]> = Extract<Command, { op: Op }>;

export const requireNode = (design: Design, op: Command["op"], nodeId: string): NodeInstance => {
  const node = nodeById(design, nodeId);
  if (!node) throw new CommandError(op, `this design has no node \`${nodeId}\``);
  return node;
};

export const requireEdge = (design: Design, op: Command["op"], edgeId: string): Edge => {
  const edge = edgeById(design, edgeId);
  if (!edge) throw new CommandError(op, `this design has no edge \`${edgeId}\``);
  return edge;
};

export const requireGroup = (design: Design, op: Command["op"], groupId: string): Group => {
  const group = groupById(design, groupId);
  if (!group) throw new CommandError(op, `this design has no group \`${groupId}\``);
  return group;
};

/**
 * Put `item` back at `index`, or append when there is none.
 *
 * Array position is not semantic — `canonicalDesignForm` sorts id-bearing
 * arrays precisely because it is not — but it IS visible: `placedNodes` falls
 * back to `fallbackPosition(index)` for an unpositioned node. An inverse that
 * restored presence without position would reshuffle the board.
 */
export const withInserted = <T>(items: readonly T[], item: T, index: number | undefined): T[] =>
  index === undefined ? [...items, item] : [...items.slice(0, index), item, ...items.slice(index)];
