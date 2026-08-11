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

  const withNode: Design = { ...design, nodes: [...design.nodes, command.node] };

  return {
    design: command.layout ? writeLayout(withNode, command.node.id, command.layout) : withNode,
    dirty: dirtySet({ nodes: new Set([command.node.id]) }),
  };
};

/**
 * Deleting a node deletes its edges with it.
 *
 * An edge whose endpoint is gone does not make a lesser design, it makes an
 * invalid one — `findIntegrityProblems` rejects it — so the alternative to
 * cascading is not "keep the edges", it is "refuse the delete".
 *
 * Putting them back is undo's problem, and undo replays the log from a
 * snapshot instead of inverting operations, so the cascade needs no inverse.
 * Under inverse-op undo this command would have to carry the edges it
 * swallowed, which is exactly the bookkeeping replay avoids.
 */
const removeNode = (design: Design, command: CommandOf<"removeNode">): CommandResult => {
  requireNode(design, "removeNode", command.nodeId);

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

  return {
    design: eraseLayout(withoutNode, command.nodeId),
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
  requireNode(design, "setParam", command.nodeId);

  return {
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
  requireNode(design, "unsetParam", command.nodeId);

  return {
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
  requireNode(design, "setReplicas", command.nodeId);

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
    design: { ...design, edges: [...design.edges, command.edge] },
    dirty: edgeDirty(command.edge),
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

  return {
    design: {
      ...design,
      edges: design.edges.map((candidate) => (candidate.id === command.edgeId ? next : candidate)),
    },
    // Rewiring dirties four nodes, not two: the ends it left as well as the
    // ends it arrived at.
    dirty: edgeDirty(edge, next),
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
        : [...groups, group],
    },
    dirty: dirtySet({
      nodes: new Set(moved.filter(isNode)),
      groups: new Set([group.id, ...moved.filter((child) => !isNode(child))]),
    }),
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
  requireGroup(design, "removeGroup", command.groupId);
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

  return {
    design: {
      ...design,
      groups: groups.filter((group) => group.id !== command.groupId).map(withoutDeletedGroup),
    },
    dirty: dirtySet({
      groups: new Set([
        command.groupId,
        ...evicted.map((group) => group.id),
        ...reparented.map((group) => group.id),
      ]),
    }),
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

  return {
    design: writeLayout(design, command.nodeId, command.to),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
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
    // A batch is a fold, which is what `applyCommands` already is. It is also
    // all-or-nothing for free, from purity: a command that throws halfway
    // leaves the caller holding the design it passed in, because nothing was
    // ever mutated. The same guarantee costs a rollback path in a design that
    // edits in place.
    case "batch":
      return applyCommands(design, command.commands);
  }
}

/** Fold a sequence onto a design. Replay, and therefore undo, is this call. */
export function applyCommands(design: Design, commands: readonly Command[]): CommandResult {
  return commands.reduce<CommandResult>(
    (accumulated, command) => {
      const result = applyCommand(accumulated.design, command);
      return { design: result.design, dirty: mergeDirty(accumulated.dirty, result.dirty) };
    },
    { design, dirty: dirtySet({}) },
  );
}
