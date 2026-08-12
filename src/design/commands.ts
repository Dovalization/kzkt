import {
  type Design,
  Edge,
  type EdgePatch,
  type Group,
  type LayoutHint,
  type NodeInstance,
} from "@/design/design";

import type { Command } from "@/design/history";

/**
 * Which objects the renderer has to repaint.
 *
 * Derived here rather than diffed afterwards because the reducer already knows
 * — it just touched them — whereas a diff would rediscover it by walking two
 * whole designs and comparing.
 *
 * Read it as a lower bound on what changed, never an exact account. Repainting
 * something clean costs a frame; missing something dirty leaves a wrong pixel
 * on screen until an unrelated edit happens to repaint it, and that gets
 * blamed on the renderer for a week. Where a command's blast radius is
 * arguable, this errs wide.
 */
export interface DirtySet {
  nodes: Set<string>;
  edges: Set<string>;
  groups: Set<string>;
}

/**
 * The nodes a command CLAIMS, for locking. Not the nodes it dirties.
 *
 * `DirtySet` is the wrong answer even though it is already computed and already
 * guaranteed to agree with the reducer: it includes what a command touches
 * indirectly, so dragging a node dirties the edges hanging off it, and locking
 * by dirtiness would make those unavailable to everybody else for fifteen
 * seconds over an edit that never named them.
 *
 * Node-scoped because the phase is one editor per NODE. An edge or group
 * command claims nothing, which means two people can still collide there —
 * accepted for now rather than hidden: the collision is visible in the history
 * and neither edit is lost, where a wrong lock is silent and blocks work.
 */
export const claimedNodesOf = (command: Command): string[] => {
  switch (command.op) {
    case "addNode":
      // Nobody can be holding an id that did not exist a moment ago, but it is
      // claimed all the same — the next command about it should find it yours.
      return [command.node.id];
    case "removeNode":
    case "setParam":
    case "unsetParam":
    case "setReplicas":
    case "move":
    case "unsetLayout":
      return [command.nodeId];
    case "batch":
      return [...new Set(command.commands.flatMap(claimedNodesOf))];
    default:
      return [];
  }
};

/**
 * Both halves of one walk.
 *
 * Splitting this into `applyCommand` and a separate `dirtyFor` would mean
 * traversing the command twice and keeping the two traversals in agreement by
 * hand. They would drift, and the symptom — a stale screen — reads as a
 * renderer bug rather than a reducer one.
 */
export interface CommandResult {
  design: Design;
  dirty: DirtySet;
  /**
   * The command that puts this one back, computed from the pre-state this
   * function already has.
   *
   * Undo is a forward `Command` appended to the log rather than a cursor moved
   * back over it (`docs/MILESTONE-15.md`). Every inverse here is derived from
   * `design` as it stood BEFORE the command — which is the argument, so nothing
   * has to be remembered separately — and none of them consults the registry,
   * because an inverse that resolved a default would make replay depend on the
   * registry version.
   */
  inverse: Command;
}

export class CommandError extends Error {
  constructor(op: Command["op"], detail: string) {
    super(`${op}: ${detail}`);
    this.name = "CommandError";
  }
}

type CommandOf<Op extends Command["op"]> = Extract<Command, { op: Op }>;

const dirtySet = (parts: Partial<DirtySet>): DirtySet => ({
  nodes: parts.nodes ?? new Set(),
  edges: parts.edges ?? new Set(),
  groups: parts.groups ?? new Set(),
});

export const emptyDirty = (): DirtySet => dirtySet({});

/** Everything in a design, for when a whole document arrives at once. */
export const wholeDesignDirty = (design: Design): DirtySet =>
  dirtySet({
    nodes: new Set(design.nodes.map((node) => node.id)),
    edges: new Set(design.edges.map((edge) => edge.id)),
    groups: new Set((design.groups ?? []).map((group) => group.id)),
  });

export const mergeDirty = (left: DirtySet, right: DirtySet): DirtySet => ({
  nodes: new Set([...left.nodes, ...right.nodes]),
  edges: new Set([...left.edges, ...right.edges]),
  groups: new Set([...left.groups, ...right.groups]),
});

const requireNode = (design: Design, op: Command["op"], nodeId: string): NodeInstance => {
  const node = design.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) throw new CommandError(op, `this design has no node \`${nodeId}\``);
  return node;
};

const requireEdge = (design: Design, op: Command["op"], edgeId: string): Edge => {
  const edge = design.edges.find((candidate) => candidate.id === edgeId);
  if (!edge) throw new CommandError(op, `this design has no edge \`${edgeId}\``);
  return edge;
};

const requireGroup = (design: Design, op: Command["op"], groupId: string): Group => {
  const group = (design.groups ?? []).find((candidate) => candidate.id === groupId);
  if (!group) throw new CommandError(op, `this design has no group \`${groupId}\``);
  return group;
};

/**
 * Put `item` back at `index`, or append when there is none.
 *
 * Array position is not semantic — `canonicalDesignForm` sorts id-bearing
 * arrays precisely because it is not — but it IS visible: `placedNodes` falls
 * back to `fallbackPosition(index)` for an unpositioned node, and both layers
 * draw in array order. So an inverse that restores presence without position
 * reshuffles the board, which is a regression replay-based undo never had.
 */
const insertedAt = <T>(items: readonly T[], item: T, index: number | undefined): T[] =>
  index === undefined ? [...items, item] : [...items.slice(0, index), item, ...items.slice(index)];

const mapNode = (
  design: Design,
  nodeId: string,
  update: (node: NodeInstance) => NodeInstance,
): Design => ({
  ...design,
  nodes: design.nodes.map((node) => (node.id === nodeId ? update(node) : node)),
});

/**
 * An empty `layout` record and an absent one describe the same design, and only
 * one of them is tidy: deleting the last positioned node should hand back the
 * design you started with, not one carrying an empty husk.
 */
const withLayout = (design: Design, layout: Record<string, LayoutHint>): Design => {
  if (Object.keys(layout).length > 0) return { ...design, layout };
  const withoutLayout = { ...design };
  delete withoutLayout.layout;
  return withoutLayout;
};

/** `withLayout`'s twin: an empty `groups` list and an absent one are the same
 *  design, and only one of them round-trips. Removing the last group has to
 *  hand back the design you started with, not one carrying an empty husk —
 *  otherwise undoing a group's creation moves the content hash. */
const withGroups = (design: Design, groups: Group[]): Design => {
  if (groups.length > 0) return { ...design, groups };
  const withoutGroups = { ...design };
  delete withoutGroups.groups;
  return withoutGroups;
};

const writeLayout = (design: Design, nodeId: string, hint: LayoutHint): Design =>
  withLayout(design, { ...design.layout, [nodeId]: hint });

const eraseLayout = (design: Design, nodeId: string): Design =>
  withLayout(
    design,
    Object.fromEntries(Object.entries(design.layout ?? {}).filter(([key]) => key !== nodeId)),
  );

const addNode = (design: Design, command: CommandOf<"addNode">): CommandResult => {
  if (design.nodes.some((node) => node.id === command.node.id)) {
    throw new CommandError("addNode", `node \`${command.node.id}\` is already in this design`);
  }

  const withNode: Design = {
    ...design,
    nodes: insertedAt(design.nodes, command.node, command.index),
  };

  return {
    design: command.layout ? writeLayout(withNode, command.node.id, command.layout) : withNode,
    dirty: dirtySet({ nodes: new Set([command.node.id]) }),
    inverse: { op: "removeNode", nodeId: command.node.id },
  };
};

/**
 * Deleting a node deletes its edges with it.
 *
 * An edge whose endpoint is gone does not make a lesser design, it makes an
 * invalid one — `findIntegrityProblems` rejects it — so the alternative to
 * cascading is not "keep the edges", it is "refuse the delete".
 *
 * Putting them back is this command's inverse, and it is the heavy one — the
 * cost this comment predicted before Phase 15 chose to pay it:
 *
 *   > Under inverse-op undo this command would have to carry the edges it
 *   > swallowed, which is exactly the bookkeeping replay avoids.
 *
 * So it carries them. The inverse is a batch that re-adds the node with its
 * layout hint, then every edge that fell with it, then each group it was
 * evicted from — restored as whole `setGroup`s rather than re-inserted
 * children, which is what preserves their child ORDER and makes the round trip
 * deep-equal rather than merely equivalent. The order inside the batch matters:
 * `addEdge` and `setGroup` both refuse to name a node that is not there yet.
 */
const removeNode = (design: Design, command: CommandOf<"removeNode">): CommandResult => {
  const node = requireNode(design, "removeNode", command.nodeId);

  const orphaned = design.edges.filter(
    (edge) => edge.from.node === command.nodeId || edge.to.node === command.nodeId,
  );
  const orphanedIds = new Set(orphaned.map((edge) => edge.id));
  const groups = design.groups ?? [];
  const evicted = groups.filter((group) => group.children.includes(command.nodeId));

  const withoutNode: Design = {
    ...design,
    nodes: design.nodes.filter((node) => node.id !== command.nodeId),
    edges: design.edges.filter((edge) => !orphanedIds.has(edge.id)),
    ...(design.groups
      ? {
          groups: groups.map((group) => ({
            ...group,
            children: group.children.filter((child) => child !== command.nodeId),
          })),
        }
      : {}),
  };

  const layout = design.layout?.[command.nodeId];
  const nodeIndex = design.nodes.findIndex((candidate) => candidate.id === command.nodeId);
  const restore: Command[] = [
    { op: "addNode", node, index: nodeIndex, ...(layout ? { layout } : {}) },
    ...orphaned.map((edge): Command => ({
      op: "addEdge",
      edge,
      index: design.edges.findIndex((candidate) => candidate.id === edge.id),
    })),
    ...evicted.map((group): Command => ({ op: "setGroup", group })),
  ];

  return {
    design: eraseLayout(withoutNode, command.nodeId),
    inverse: { op: "batch", label: `restored ${command.nodeId}`, commands: restore },
    dirty: dirtySet({
      // The nodes at the far end of each cascaded edge repaint too — their
      // ports are free now. `removeEdge` has always marked both ends; the
      // cascade quietly did not, which would have left a connected-looking
      // port on a node whose neighbour is gone.
      nodes: new Set([
        command.nodeId,
        ...orphaned.flatMap((edge) => [edge.from.node, edge.to.node]),
      ]),
      edges: orphanedIds,
      groups: new Set(evicted.map((group) => group.id)),
    }),
  };
};

/**
 * Writing a param the registry would have defaulted to anyway still records the
 * key. `params` is sparse because it holds what the user *touched*, and setting
 * a value to the default is touching it — the engine could not tell the
 * difference regardless, since deciding that would need the registry it is not
 * allowed to load.
 */
const setParam = (design: Design, command: CommandOf<"setParam">): CommandResult => {
  const previous = requireNode(design, "setParam", command.nodeId).params?.[command.key];

  return {
    inverse:
      previous === undefined
        ? { op: "unsetParam", nodeId: command.nodeId, key: command.key }
        : { op: "setParam", nodeId: command.nodeId, key: command.key, value: previous },
    design: mapNode(design, command.nodeId, (node) => ({
      ...node,
      params: { ...node.params, [command.key]: command.value },
    })),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

/**
 * Removes a param key, putting the registry default back in force.
 *
 * `params` is omitted entirely once its last key goes, rather than left as an
 * empty object. That is not tidiness: the inverse of `setParam` on a key that
 * was not there before is this command, and a round trip has to land on a
 * design deep-equal to the one it started from. `{}` where `undefined` was
 * moves the content hash, which would make undo change a design's identity —
 * invariant 11.
 *
 * A key that is not there is a no-op rather than an error. It is reachable
 * honestly: `undo` of an `unsetParam` is a `setParam`, and replaying a log
 * whose registry defaults have shifted underneath it can ask to clear a key
 * already absent. Invariant 6 says a design stays simulable, not that every
 * command finds work to do.
 */
const unsetParam = (design: Design, command: CommandOf<"unsetParam">): CommandResult => {
  const previous = requireNode(design, "unsetParam", command.nodeId).params?.[command.key];

  return {
    // Clearing a key that was not there is a no-op, and so is its inverse.
    inverse:
      previous === undefined
        ? { op: "unsetParam", nodeId: command.nodeId, key: command.key }
        : { op: "setParam", nodeId: command.nodeId, key: command.key, value: previous },
    design: mapNode(design, command.nodeId, (node) => {
      if (!node.params || !(command.key in node.params)) return node;

      const kept = Object.entries(node.params).filter(([key]) => key !== command.key);
      const { params, ...withoutParams } = node;
      return kept.length === 0 ? withoutParams : { ...node, params: Object.fromEntries(kept) };
    }),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

const setReplicas = (design: Design, command: CommandOf<"setReplicas">): CommandResult => {
  const previous = requireNode(design, "setReplicas", command.nodeId).replicas;

  // Zero is allowed and one-and-a-half is not. A scaled-to-zero service is
  // something you model on purpose, and the solver reads it as no capacity;
  // a fractional replica is a slipped keystroke that would silently become a
  // fractional capacity.
  if (!Number.isInteger(command.replicas) || command.replicas < 0) {
    throw new CommandError(
      "setReplicas",
      `replicas must be a whole number of instances, got ${command.replicas}`,
    );
  }

  return {
    design: mapNode(design, command.nodeId, (node) => ({ ...node, replicas: command.replicas })),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
    inverse: { op: "setReplicas", nodeId: command.nodeId, replicas: previous },
  };
};

// Both endpoints repaint alongside the edge: a port draws differently once
// something is plugged into it, so an edge appearing or leaving changes the
// nodes at each end even though neither of them was edited.
const edgeDirty = (...edges: Edge[]): DirtySet =>
  dirtySet({
    edges: new Set(edges.map((edge) => edge.id)),
    nodes: new Set(edges.flatMap((edge) => [edge.from.node, edge.to.node])),
  });

const addEdge = (design: Design, command: CommandOf<"addEdge">): CommandResult => {
  if (design.edges.some((edge) => edge.id === command.edge.id)) {
    throw new CommandError("addEdge", `edge \`${command.edge.id}\` is already in this design`);
  }

  requireNode(design, "addEdge", command.edge.from.node);
  requireNode(design, "addEdge", command.edge.to.node);

  return {
    design: { ...design, edges: insertedAt(design.edges, command.edge, command.index) },
    dirty: edgeDirty(command.edge),
    inverse: { op: "removeEdge", edgeId: command.edge.id },
  };
};

const removeEdge = (design: Design, command: CommandOf<"removeEdge">): CommandResult => {
  const edge = requireEdge(design, "removeEdge", command.edgeId);

  return {
    design: {
      ...design,
      edges: design.edges.filter((candidate) => candidate.id !== command.edgeId),
    },
    dirty: edgeDirty(edge),
    inverse: {
      op: "addEdge",
      edge,
      index: design.edges.findIndex((candidate) => candidate.id === command.edgeId),
    },
  };
};

/** The keys a patch names but leaves empty — an explicit request to clear. */
const clearedBy = (patch: EdgePatch): Set<string> =>
  new Set(
    Object.entries(patch)
      .filter(([, value]) => value === undefined)
      .map(([key]) => key),
  );

const omitting = (edge: Edge, keys: Set<string>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(edge).filter(([key]) => !keys.has(key)));

/** The keys a patch names and gives a value to — its other half. */
const setBy = (patch: EdgePatch): Record<string, unknown> =>
  Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));

/**
 * A key present with `undefined` clears the field; a key absent leaves it
 * alone.
 *
 * `EdgePatch` is `Edge.partial()`, which admits both, and the distinction is
 * the only way an inspector clears an optional field. Under a plain spread
 * `{ timeoutMs: undefined }` and `{}` are the same patch, so clearing a timeout
 * would silently keep the old one — a wrong number is worse here than a missing
 * one, because the solver will happily use it.
 *
 * The result goes back through `Edge` rather than being asserted into shape.
 * Clearing a required field has to be refused, and the schema already knows
 * which those are — deciding it here meant introspecting `Edge.shape` for a
 * required-key set and then casting the result anyway, which is two ways of
 * restating the schema instead of asking it.
 */
const patched = (edge: Edge, patch: EdgePatch): Edge => {
  const result = Edge.safeParse({ ...omitting(edge, clearedBy(patch)), ...setBy(patch) });

  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `\`${issue.path.join(".")}\`: ${issue.message}`)
      .join("; ");
    throw new CommandError("patchEdge", `the patch would leave this edge invalid — ${detail}`);
  }

  return result.data;
};

const patchEdge = (design: Design, command: CommandOf<"patchEdge">): CommandResult => {
  const edge = requireEdge(design, "patchEdge", command.edgeId);

  // An id is the edge's identity in the history log. Rewriting it here would
  // leave every earlier entry pointing at nothing.
  if ("id" in command.patch && command.patch.id !== edge.id) {
    throw new CommandError("patchEdge", "an edge id cannot be patched, only its fields");
  }

  const next = patched(edge, command.patch);
  requireNode(design, "patchEdge", next.from.node);
  requireNode(design, "patchEdge", next.to.node);

  // The same keys, carrying what they held before. A key the edge did not have
  // reads back as `undefined`, which `clearedBy` already treats as "clear it" —
  // so a patch that ADDED a field inverts to one that removes it, with no
  // special case.
  const before: Record<string, unknown> = Object.fromEntries(Object.entries(edge));
  const restore = Object.fromEntries(
    Object.keys(command.patch).map((key) => [key, before[key]]),
  ) as EdgePatch;

  return {
    design: {
      ...design,
      edges: design.edges.map((candidate) => (candidate.id === command.edgeId ? next : candidate)),
    },
    // Rewiring dirties four nodes, not two: the ends it left as well as the
    // ends it arrived at.
    dirty: edgeDirty(edge, next),
    inverse: { op: "patchEdge", edgeId: command.edgeId, patch: restore },
  };
};

const setGroup = (design: Design, command: CommandOf<"setGroup">): CommandResult => {
  const { group } = command;
  const groups = design.groups ?? [];
  const isNode = (id: string) => design.nodes.some((node) => node.id === id);

  group.children.forEach((child) => {
    if (isNode(child) || groups.some((candidate) => candidate.id === child)) return;
    throw new CommandError(
      "setGroup",
      `\`${group.id}\` claims a child \`${child}\` that is not in this design`,
    );
  });

  if (group.parent && !groups.some((candidate) => candidate.id === group.parent)) {
    throw new CommandError(
      "setGroup",
      `\`${group.id}\` names a parent \`${group.parent}\` that is not in this design`,
    );
  }

  const existing = groups.find((candidate) => candidate.id === group.id);
  const before = existing?.children ?? [];
  // A node draws differently inside a box than outside one, so anything that
  // joined or left repaints even though nothing about it changed.
  const moved = [
    ...group.children.filter((child) => !before.includes(child)),
    ...before.filter((child) => !group.children.includes(child)),
  ];

  return {
    design: {
      ...design,
      groups: existing
        ? groups.map((candidate) => (candidate.id === group.id ? group : candidate))
        : insertedAt(groups, group, command.index),
    },
    dirty: dirtySet({
      nodes: new Set(moved.filter(isNode)),
      groups: new Set([group.id, ...moved.filter((child) => !isNode(child))]),
    }),
    // Restoring the whole previous group rather than patching it back keeps its
    // child order, which is what makes the round trip deep-equal.
    inverse: existing
      ? { op: "setGroup", group: existing }
      : { op: "removeGroup", groupId: group.id },
  };
};

/**
 * Deleting a group deletes nothing else — its children stay in the design
 * exactly as they were, only ungrouped. Organisational, not structural:
 * unlike an edge's endpoints, nothing about a node depends on which group,
 * if any, contains it, so there is no invalid state to cascade away from.
 *
 * A group can reference another two ways — as a `children` entry (nested
 * inside it) or by naming it `parent` (`setGroup` validates both) — and
 * both need clearing here, the same asymmetry `removeNode` draws for
 * edges: a reference is dropped, not the group holding it.
 */
const removeGroup = (design: Design, command: CommandOf<"removeGroup">): CommandResult => {
  const removed = requireGroup(design, "removeGroup", command.groupId);
  const groups = design.groups ?? [];

  const evicted = groups.filter((group) => group.children.includes(command.groupId));
  const reparented = groups.filter((group) => group.parent === command.groupId);

  const withoutDeletedGroup = (group: Group): Group => {
    const evictedChildren = group.children.includes(command.groupId)
      ? { ...group, children: group.children.filter((child) => child !== command.groupId) }
      : group;

    if (evictedChildren.parent !== command.groupId) return evictedChildren;
    const reparentedToTop = { ...evictedChildren };
    delete reparentedToTop.parent;
    return reparentedToTop;
  };

  // The group itself first: `setGroup` refuses to name a child or a parent that
  // is not in the design yet, and the references below name exactly this one.
  // Deduped because a group can be both a holder and a child of the same group.
  const referring = [
    ...new Map([...evicted, ...reparented].map((group) => [group.id, group])).values(),
  ];
  const removedIndex = groups.findIndex((group) => group.id === command.groupId);
  const restore: Command[] = [
    { op: "setGroup", group: removed, index: removedIndex },
    ...referring.map((group): Command => ({ op: "setGroup", group })),
  ];

  return {
    design: withGroups(
      design,
      groups.filter((group) => group.id !== command.groupId).map(withoutDeletedGroup),
    ),
    dirty: dirtySet({
      groups: new Set([
        command.groupId,
        ...evicted.map((group) => group.id),
        ...reparented.map((group) => group.id),
      ]),
    }),
    inverse: { op: "batch", label: `restored ${command.groupId}`, commands: restore },
  };
};

/**
 * The one command whose effect is outside the content hash but inside the dirty
 * set. Identity and repaint are different questions — nudging a node four
 * pixels changes what is on screen without changing what was designed — and
 * `move` is where the two answers disagree.
 */
const move = (design: Design, command: CommandOf<"move">): CommandResult => {
  requireNode(design, "move", command.nodeId);

  const previous = design.layout?.[command.nodeId];

  return {
    design: writeLayout(design, command.nodeId, command.to),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
    // No previous hint means this node was auto-laid-out, and putting it back
    // means removing the key rather than pinning it where it happened to be.
    inverse: previous
      ? { op: "move", nodeId: command.nodeId, to: previous }
      : { op: "unsetLayout", nodeId: command.nodeId },
  };
};

/** `move`'s inverse for a node that had no hint. Nothing dispatches it forward. */
const unsetLayout = (design: Design, command: CommandOf<"unsetLayout">): CommandResult => {
  requireNode(design, "unsetLayout", command.nodeId);
  const previous = design.layout?.[command.nodeId];

  return {
    design: eraseLayout(design, command.nodeId),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
    inverse: previous
      ? { op: "move", nodeId: command.nodeId, to: previous }
      : { op: "unsetLayout", nodeId: command.nodeId },
  };
};

/**
 * Apply one command to a design and hand back a new one.
 *
 * Pure and deterministic: no clock, no id generation, no ambient state. Ids
 * arrive on the command — `addNode` carries a whole `NodeInstance` — because a
 * reducer that minted its own would replay differently every time, and replay
 * is how undo works here.
 *
 * Invalid commands throw rather than quietly doing nothing. Undo replays the
 * log from the nearest snapshot, so a command that no-ops on the way forward
 * and no-ops on the way back is merely invisible, while one that no-ops forward
 * and acts backward corrupts the document. Failing at the point of application
 * is the only version of this that stays debuggable.
 */
export function applyCommand(design: Design, command: Command): CommandResult {
  switch (command.op) {
    case "addNode":
      return addNode(design, command);
    case "removeNode":
      return removeNode(design, command);
    case "setParam":
      return setParam(design, command);
    case "unsetParam":
      return unsetParam(design, command);
    case "setReplicas":
      return setReplicas(design, command);
    case "addEdge":
      return addEdge(design, command);
    case "removeEdge":
      return removeEdge(design, command);
    case "patchEdge":
      return patchEdge(design, command);
    case "setGroup":
      return setGroup(design, command);
    case "removeGroup":
      return removeGroup(design, command);
    case "move":
      return move(design, command);
    case "unsetLayout":
      return unsetLayout(design, command);
    // A batch is a fold, which is what `applyCommands` already is. It is also
    // all-or-nothing for free, from purity: a command that throws halfway
    // leaves the caller holding the design it passed in, because nothing was
    // ever mutated. The same guarantee costs a rollback path in a design that
    // edits in place.
    case "batch":
      return applyCommands(design, command.commands, command.label);
  }
}

/**
 * Fold a sequence onto a design. Replay is this call.
 *
 * The composed inverse is the members' inverses in REVERSE order, which is easy
 * to get wrong and produces a design that is subtly not the one you started
 * from: undoing `add node, add edge` has to drop the edge before the node, or
 * the node still has an edge hanging off it and refuses to go.
 */
export function applyCommands(
  design: Design,
  commands: readonly Command[],
  label = "batch",
): CommandResult {
  const folded = commands.reduce<{ design: Design; dirty: DirtySet; inverses: Command[] }>(
    (accumulated, command) => {
      const result = applyCommand(accumulated.design, command);
      return {
        design: result.design,
        dirty: mergeDirty(accumulated.dirty, result.dirty),
        inverses: [result.inverse, ...accumulated.inverses],
      };
    },
    { design, dirty: dirtySet({}), inverses: [] },
  );

  return {
    design: folded.design,
    dirty: folded.dirty,
    inverse: { op: "batch", label, commands: folded.inverses },
  };
}
