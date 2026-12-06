import {
  type Design,
  Edge,
  type EdgePatch,
  type EdgeRoute,
  type Group,
  type LayoutHint,
  type NodeInstance,
} from "./design";
import { edgeById, groupById, nodeById } from "./lookup";

import type { Command } from "./history";
import type { Provenance } from "kzkt/primitives";

/**
 * Which objects the renderer has to repaint — a lower bound on what changed,
 * never an exact account. Where a command's blast radius is arguable this errs
 * wide, for the reason Phase 15 gives.
 */
export interface DirtySet {
  nodes: Set<string>;
  edges: Set<string>;
  groups: Set<string>;
}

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

type CommandWithOp<Op extends Command["op"]> = Extract<Command, { op: Op }>;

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
  const node = nodeById(design, nodeId);
  if (!node) throw new CommandError(op, `this design has no node \`${nodeId}\``);
  return node;
};

const requireEdge = (design: Design, op: Command["op"], edgeId: string): Edge => {
  const edge = edgeById(design, edgeId);
  if (!edge) throw new CommandError(op, `this design has no edge \`${edgeId}\``);
  return edge;
};

const requireGroup = (design: Design, op: Command["op"], groupId: string): Group => {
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
 * one of them round-trips: deleting the last positioned node has to hand back
 * the design you started with, not one carrying an empty husk.
 */
const withLayout = (design: Design, layout: Record<string, LayoutHint>): Design => {
  if (Object.keys(layout).length > 0) return { ...design, layout };
  const withoutLayout = { ...design };
  delete withoutLayout.layout;
  return withoutLayout;
};

/** `withLayout`'s twin, for the same round-trip reason: undoing a group's
 *  creation must not leave the design comparing as changed. */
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

/**
 * The design without these edges' routes, and with no `routes` key once none is left:
 * an empty `routes: {}` is a section that says nothing, and the format writes no key
 * for no routes.
 */
const eraseRoutes = (design: Design, edgeIds: ReadonlySet<string>): Design => {
  const routes = Object.fromEntries(
    Object.entries(design.routes ?? {}).filter(([edgeId]) => !edgeIds.has(edgeId)),
  );
  if (Object.keys(routes).length > 0) return { ...design, routes };

  const withoutRoutes = { ...design };
  delete withoutRoutes.routes;
  return withoutRoutes;
};

/** `undefined` once no entry is left, because the format writes no key for no entries. */
const withoutEntries = (
  provenance: Provenance | undefined,
  fields: readonly string[],
): Provenance | undefined => {
  const kept = Object.entries(provenance ?? {}).filter(([field]) => !fields.includes(field));
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
};

const withoutFieldProvenance = (node: NodeInstance, field: string): NodeInstance => {
  if (node.provenance?.[field] === undefined) return node;

  const kept = withoutEntries(node.provenance, [field]);
  const { provenance, ...unmarked } = node;
  return kept === undefined ? unmarked : { ...node, provenance: kept };
};

/** `inverse`, then the entry that the edit removed from `field`. ADR-040 */
const restoringProvenance = (node: NodeInstance, field: string, inverse: Command): Command => {
  const source = node.provenance?.[field]?.source;
  if (source === undefined) return inverse;

  return {
    op: "batch",
    label: `restored ${node.id} ${field}`,
    commands: [inverse, { op: "setProvenance", nodeId: node.id, field, source }],
  };
};

const addNode = (design: Design, command: CommandWithOp<"addNode">): CommandResult => {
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
 * Deleting a node deletes its edges and their routes with it — an edge whose endpoint is gone
 * makes an invalid design, so the alternative to cascading is refusing the
 * delete rather than keeping the edges.
 *
 * The inverse therefore carries everything that fell: the node with its layout
 * hint, then the edges and their routes, then each group it was evicted from — whole
 * `setGroup`s, which is what preserves child ORDER and makes the round trip
 * deep-equal. The order inside the batch is load-bearing, since `addEdge` and
 * `setGroup` both refuse to name a node that is not there yet.
 */
const removeNode = (design: Design, command: CommandWithOp<"removeNode">): CommandResult => {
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
    ...orphaned.flatMap((edge): Command[] => {
      const route = design.routes?.[edge.id];
      return route ? [{ op: "setEdgeRoute", edgeId: edge.id, route }] : [];
    }),
    ...evicted.map((group): Command => ({ op: "setGroup", group })),
  ];

  return {
    design: eraseLayout(eraseRoutes(withoutNode, orphanedIds), command.nodeId),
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
 * key: `params` holds what the user touched, and this reducer could not tell
 * the difference regardless — deciding it needs the registry it may not load.
 */
const setParam = (design: Design, command: CommandWithOp<"setParam">): CommandResult => {
  const node = requireNode(design, "setParam", command.nodeId);
  const previous = node.params?.[command.key];

  return {
    inverse: restoringProvenance(
      node,
      command.key,
      previous === undefined
        ? { op: "unsetParam", nodeId: command.nodeId, key: command.key }
        : { op: "setParam", nodeId: command.nodeId, key: command.key, value: previous },
    ),
    design: mapNode(design, command.nodeId, (each) => ({
      ...withoutFieldProvenance(each, command.key),
      params: { ...each.params, [command.key]: command.value },
    })),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

/**
 * Removes a param key, putting the registry default back in force.
 *
 * `params` is omitted entirely once its last key goes rather than left as `{}`,
 * so that a `setParam`/`unsetParam` round trip lands on a design deep-equal to
 * the one it started from.
 *
 * A key that is not there is a no-op rather than an error, and reachable
 * honestly: replaying a log whose registry defaults have shifted underneath it
 * can ask to clear a key already absent.
 */
const unsetParam = (design: Design, command: CommandWithOp<"unsetParam">): CommandResult => {
  const node = requireNode(design, "unsetParam", command.nodeId);
  const previous = node.params?.[command.key];

  return {
    // Clearing a key that was not there is a no-op, and so is its inverse.
    inverse: restoringProvenance(
      node,
      command.key,
      previous === undefined
        ? { op: "unsetParam", nodeId: command.nodeId, key: command.key }
        : { op: "setParam", nodeId: command.nodeId, key: command.key, value: previous },
    ),
    design: mapNode(design, command.nodeId, (each) => {
      const unmarked = withoutFieldProvenance(each, command.key);
      if (!unmarked.params || !(command.key in unmarked.params)) return unmarked;

      const kept = Object.entries(unmarked.params).filter(([key]) => key !== command.key);
      const { params, ...withoutParams } = unmarked;
      return kept.length === 0 ? withoutParams : { ...unmarked, params: Object.fromEntries(kept) };
    }),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

const setProvenance = (design: Design, command: CommandWithOp<"setProvenance">): CommandResult => {
  const node = requireNode(design, "setProvenance", command.nodeId);
  const previous = node.provenance?.[command.field]?.source;

  return {
    inverse:
      previous === undefined
        ? { op: "unsetProvenance", nodeId: command.nodeId, field: command.field }
        : { op: "setProvenance", nodeId: command.nodeId, field: command.field, source: previous },
    design: mapNode(design, command.nodeId, (each) => ({
      ...each,
      provenance: { ...each.provenance, [command.field]: { source: command.source } },
    })),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

/** An absent entry is a no-op, as an absent key is for `unsetParam`. */
const unsetProvenance = (
  design: Design,
  command: CommandWithOp<"unsetProvenance">,
): CommandResult => {
  const node = requireNode(design, "unsetProvenance", command.nodeId);

  return {
    inverse: restoringProvenance(node, command.field, {
      op: "unsetProvenance",
      nodeId: command.nodeId,
      field: command.field,
    }),
    design: mapNode(design, command.nodeId, (each) => withoutFieldProvenance(each, command.field)),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

const setReplicas = (design: Design, command: CommandWithOp<"setReplicas">): CommandResult => {
  const node = requireNode(design, "setReplicas", command.nodeId);

  // Zero is allowed and one-and-a-half is not: scaled-to-zero is something you
  // model on purpose, a fractional replica is a slipped keystroke.
  if (!Number.isInteger(command.replicas) || command.replicas < 0) {
    throw new CommandError(
      "setReplicas",
      `replicas must be a whole number of instances, got ${command.replicas}`,
    );
  }

  return {
    design: mapNode(design, command.nodeId, (each) => ({
      ...withoutFieldProvenance(each, "replicas"),
      replicas: command.replicas,
    })),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
    inverse: restoringProvenance(node, "replicas", {
      op: "setReplicas",
      nodeId: command.nodeId,
      replicas: node.replicas,
    }),
  };
};

/**
 * Whether this fleet grows with load, and how far.
 *
 * **Nothing is validated beyond the schema, including a ceiling below the
 * floor.** `scaledReplicas` already decided that case and wrote down why —
 * "`maxReplicas` below a floor is a design somebody should fix, not a fleet
 * that shrinks below what it says it has" — so it clamps rather than refusing.
 * Rejecting here would contradict that and invariant 6 with it, and it would
 * make one document reachable or not depending on which field was set first.
 */
const setAutoscale = (design: Design, command: CommandWithOp<"setAutoscale">): CommandResult => {
  const previous = requireNode(design, "setAutoscale", command.nodeId).autoscale;

  return {
    design: mapNode(design, command.nodeId, (node) => ({
      ...node,
      autoscale: command.autoscale,
    })),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
    inverse:
      previous === undefined
        ? { op: "unsetAutoscale", nodeId: command.nodeId }
        : { op: "setAutoscale", nodeId: command.nodeId, autoscale: previous },
  };
};

/**
 * Back to a fixed fleet.
 *
 * Its own operation rather than a nullable value, and the inverse of clearing
 * nothing is clearing nothing — the same no-op `unsetNodeLabel` documents, so
 * replaying a log that clears twice stays sound.
 */
const unsetAutoscale = (
  design: Design,
  command: CommandWithOp<"unsetAutoscale">,
): CommandResult => {
  const previous = requireNode(design, "unsetAutoscale", command.nodeId).autoscale;

  return {
    design: mapNode(design, command.nodeId, (node) => {
      if (node.autoscale === undefined) return node;

      const { autoscale, ...withoutAutoscale } = node;
      return withoutAutoscale;
    }),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
    inverse:
      previous === undefined
        ? { op: "unsetAutoscale", nodeId: command.nodeId }
        : { op: "setAutoscale", nodeId: command.nodeId, autoscale: previous },
  };
};

/**
 * A node's own name, in force over the component's.
 *
 * Blank is refused rather than treated as a clear: a node labelled `""` draws
 * as an empty line where a name should be, and `unsetNodeLabel` is the
 * operation that already means "no label". Trimmed on the way in, so a stray
 * space is not a second, invisible way to spell the same name — which would
 * make two designs differ in `canonicalDesignForm` over nothing a user can
 * see.
 */
const setNodeLabel = (design: Design, command: CommandWithOp<"setNodeLabel">): CommandResult => {
  const previous = requireNode(design, "setNodeLabel", command.nodeId).label;
  const label = command.label.trim();

  if (label.length === 0) {
    throw new CommandError("setNodeLabel", "a label is a name, so it cannot be blank");
  }

  return {
    inverse:
      previous === undefined
        ? { op: "unsetNodeLabel", nodeId: command.nodeId }
        : { op: "setNodeLabel", nodeId: command.nodeId, label: previous },
    design: mapNode(design, command.nodeId, (node) => ({ ...node, label })),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

/**
 * Drops the label, putting the component's name back on the card.
 *
 * The key is removed rather than set to `undefined`, so a set/unset round trip
 * lands on a design deep-equal to the one it started from — `unsetParam`'s rule,
 * and what keeps `canonicalDesignForm` from seeing a difference that is not one.
 * A node with no label is a no-op, reachable by replaying a log that clears one
 * twice.
 */
const unsetNodeLabel = (
  design: Design,
  command: CommandWithOp<"unsetNodeLabel">,
): CommandResult => {
  const previous = requireNode(design, "unsetNodeLabel", command.nodeId).label;

  return {
    inverse:
      previous === undefined
        ? { op: "unsetNodeLabel", nodeId: command.nodeId }
        : { op: "setNodeLabel", nodeId: command.nodeId, label: previous },
    design: mapNode(design, command.nodeId, (node) => {
      if (node.label === undefined) return node;

      const { label, ...withoutLabel } = node;
      return withoutLabel;
    }),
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

const addEdge = (design: Design, command: CommandWithOp<"addEdge">): CommandResult => {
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

/**
 * Deleting an edge deletes its route with it, and the inverse puts both back. A route
 * left behind names an edge the design does not have. F1 in the Phase 52 record.
 */
const removeEdge = (design: Design, command: CommandWithOp<"removeEdge">): CommandResult => {
  const edge = requireEdge(design, "removeEdge", command.edgeId);
  const route = design.routes?.[command.edgeId];
  const restored: Command = {
    op: "addEdge",
    edge,
    index: design.edges.findIndex((candidate) => candidate.id === command.edgeId),
  };

  return {
    design: eraseRoutes(
      { ...design, edges: design.edges.filter((candidate) => candidate.id !== command.edgeId) },
      new Set([command.edgeId]),
    ),
    dirty: edgeDirty(edge),
    inverse: route
      ? {
          op: "batch",
          label: `restored ${command.edgeId}`,
          commands: [restored, { op: "setEdgeRoute", edgeId: command.edgeId, route }],
        }
      : restored,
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
 * A key present with `undefined` clears the field; a key absent leaves it alone.
 * Under a plain spread the two are the same patch, so clearing a timeout would
 * silently keep the old one — and a wrong number is worse than a missing one,
 * because the solver will happily use it.
 *
 * The result goes back through `Edge` rather than being asserted into shape, so
 * that refusing to clear a required field asks the schema rather than restating
 * which keys those are.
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

/**
 * The patch, and the removal of the entry of each field that it names. A patch
 * that names `provenance` states the entries, so it stays as it is — which is
 * what lets the inverse put them back. ADR-040
 */
const clearingProvenance = (edge: Edge, patch: EdgePatch): EdgePatch => {
  if ("provenance" in patch || edge.provenance === undefined) return patch;

  const kept = withoutEntries(edge.provenance, Object.keys(patch));
  const isKeepingEachEntry =
    kept !== undefined && Object.keys(kept).length === Object.keys(edge.provenance).length;

  return isKeepingEachEntry ? patch : { ...patch, provenance: kept };
};

const patchEdge = (design: Design, command: CommandWithOp<"patchEdge">): CommandResult => {
  const edge = requireEdge(design, "patchEdge", command.edgeId);

  // An id is the edge's identity in the history log. Rewriting it here would
  // leave every earlier entry pointing at nothing.
  if ("id" in command.patch && command.patch.id !== edge.id) {
    throw new CommandError("patchEdge", "an edge id cannot be patched, only its fields");
  }

  const patch = clearingProvenance(edge, command.patch);
  const next = patched(edge, patch);
  requireNode(design, "patchEdge", next.from.node);
  requireNode(design, "patchEdge", next.to.node);

  // The same keys carrying what they held before. A key the edge did not have
  // reads back as `undefined`, which `clearedBy` treats as "clear it", so a
  // patch that ADDED a field inverts to one that removes it with no special case.
  const before: Record<string, unknown> = Object.fromEntries(Object.entries(edge));
  const restore = Object.fromEntries(
    Object.keys(patch).map((key) => [key, before[key]]),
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

const setGroup = (design: Design, command: CommandWithOp<"setGroup">): CommandResult => {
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

  const existing = groupById(design, group.id);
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
 * Deleting a group deletes nothing else — its children stay in the design,
 * only ungrouped. Organisational rather than structural, so unlike a removed
 * node's edges there is no invalid state to cascade away from.
 *
 * A group can reference another as a `children` entry or by naming it
 * `parent`, and both need clearing here.
 */
/**
 * Rename the document.
 *
 * Trimmed, and blank is refused. The header draws the title beside the wordmark
 * with a separator between them, so an empty one leaves a stray slash pointing
 * at nothing -- and refusing HERE rather than in the field means a command that
 * arrives by relay or replay cannot carry a blank either.
 *
 * The dirty set is empty on purpose: no node, edge or group draws the title, so
 * a rename repaints the chrome and not one thing on the board.
 */
const setTitle = (design: Design, command: CommandWithOp<"setTitle">): CommandResult => {
  const title = command.title.trim();
  if (title === "") throw new CommandError("setTitle", "a title cannot be blank");

  return {
    design: { ...design, title },
    dirty: emptyDirty(),
    inverse: { op: "setTitle", title: design.title },
  };
};

const removeGroup = (design: Design, command: CommandWithOp<"removeGroup">): CommandResult => {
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
 * The one command whose effect is outside the canonical form but inside the
 * dirty set: nudging a node four pixels changes what is on screen without
 * changing what was designed.
 */
const move = (design: Design, command: CommandWithOp<"move">): CommandResult => {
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
const unsetLayout = (design: Design, command: CommandWithOp<"unsetLayout">): CommandResult => {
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
 * How an edge is drawn. `layout`'s pair, one sidecar over.
 *
 * A route is not semantic — `canonicalDesignForm` drops it with `layout` — so
 * this dirties the EDGE for redraw and changes nothing a diff would report.
 */
const setEdgeRoute = (design: Design, command: CommandWithOp<"setEdgeRoute">): CommandResult => {
  requireEdge(design, "setEdgeRoute", command.edgeId);
  const previous = design.routes?.[command.edgeId];

  return {
    design: { ...design, routes: { ...design.routes, [command.edgeId]: command.route } },
    dirty: dirtySet({ edges: new Set([command.edgeId]) }),
    // No previous route means the generator owned this edge, and putting it
    // back means removing the key rather than pinning the shape it happened to
    // have — the same reasoning `move` gives for `unsetLayout`.
    inverse: previous
      ? { op: "setEdgeRoute", edgeId: command.edgeId, route: previous }
      : { op: "unsetEdgeRoute", edgeId: command.edgeId },
  };
};

/** `setEdgeRoute`'s inverse for an edge the generator still owned. */
const unsetEdgeRoute = (
  design: Design,
  command: CommandWithOp<"unsetEdgeRoute">,
): CommandResult => {
  requireEdge(design, "unsetEdgeRoute", command.edgeId);
  const previous = design.routes?.[command.edgeId];

  return {
    design: eraseRoutes(design, new Set([command.edgeId])),
    dirty: dirtySet({ edges: new Set([command.edgeId]) }),
    inverse: previous
      ? { op: "setEdgeRoute", edgeId: command.edgeId, route: previous }
      : { op: "unsetEdgeRoute", edgeId: command.edgeId },
  };
};

/**
 * Swap an edge's ends — its own inverse.
 *
 * SEMANTIC, unlike a route: the flow genuinely goes the other way afterwards,
 * so this dirties everything downstream of both ends and a diff reports it.
 *
 * The port keys are dropped rather than swapped. They named a port chosen for
 * the old direction, both are optional, and a reversed edge naming a port that
 * does not exist that way round is a rule's business — invariant 7 says
 * questionable topologies get a finding, not a refusal.
 *
 * The route's ends swap with the edge's, because each names a place on the
 * card at that end and the cards have traded places. Left alone, a side chosen
 * for the source applied to the target and the line left it pointing away. The
 * bends reverse so they are still walked in path order. ADR-039
 */
const reverseEdge = (design: Design, command: CommandWithOp<"reverseEdge">): CommandResult => {
  const edge = requireEdge(design, "reverseEdge", command.edgeId);
  const route = design.routes?.[command.edgeId];
  const reversedRoute: EdgeRoute | undefined = route
    ? {
        ...(route.to ? { from: route.to } : {}),
        ...(route.from ? { to: route.from } : {}),
        ...(route.via ? { via: [...route.via].reverse() } : {}),
      }
    : undefined;

  const { provenance, ...unmarked } = edge;
  const keptProvenance = withoutEntries(provenance, ["from", "to"]);
  const reversed: Edge = {
    ...unmarked,
    ...(keptProvenance ? { provenance: keptProvenance } : {}),
    from: { node: edge.to.node },
    to: { node: edge.from.node },
  };
  const isLosingAnEntry = provenance?.from !== undefined || provenance?.to !== undefined;
  const swapBack: Command = { op: "reverseEdge", edgeId: command.edgeId };

  return {
    design: {
      ...design,
      edges: design.edges.map((each) => (each.id === command.edgeId ? reversed : each)),
      ...(reversedRoute ? { routes: { ...design.routes, [command.edgeId]: reversedRoute } } : {}),
    },
    dirty: dirtySet({
      edges: new Set([command.edgeId]),
      nodes: new Set([edge.from.node, edge.to.node]),
    }),
    inverse: isLosingAnEntry
      ? {
          op: "batch",
          label: `restored ${command.edgeId}`,
          commands: [swapBack, { op: "patchEdge", edgeId: command.edgeId, patch: { provenance } }],
        }
      : swapBack,
  };
};

/**
 * Apply one command to a design and hand back a new one.
 *
 * Pure and deterministic — ids arrive on the command rather than being minted
 * here, because a reducer that minted its own would replay differently every
 * time. Invalid commands throw rather than no-op: a command that no-ops forward
 * and acts backward corrupts the document.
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
    case "setProvenance":
      return setProvenance(design, command);
    case "unsetProvenance":
      return unsetProvenance(design, command);
    case "setAutoscale":
      return setAutoscale(design, command);
    case "unsetAutoscale":
      return unsetAutoscale(design, command);
    case "setNodeLabel":
      return setNodeLabel(design, command);
    case "unsetNodeLabel":
      return unsetNodeLabel(design, command);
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
    case "setEdgeRoute":
      return setEdgeRoute(design, command);
    case "unsetEdgeRoute":
      return unsetEdgeRoute(design, command);
    case "reverseEdge":
      return reverseEdge(design, command);
    case "move":
      return move(design, command);
    case "unsetLayout":
      return unsetLayout(design, command);
    case "setTitle":
      return setTitle(design, command);
    // All-or-nothing for free, from purity: a command that throws halfway
    // leaves the caller holding the design it passed in.
    case "batch":
      return applyCommands(design, command.commands, command.label);
  }
}

/**
 * Fold a sequence onto a design. Replay is this call.
 *
 * The composed inverse is the members' inverses in REVERSE order: undoing `add
 * node, add edge` has to drop the edge before the node, or the node still has
 * an edge hanging off it and refuses to go.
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
