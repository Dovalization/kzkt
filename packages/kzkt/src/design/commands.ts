import {
  CommandError,
  type CommandResult,
  type CommandWithOp,
  requireGroup,
  requireNode,
  withInserted,
} from "./command-result";
import { buildDirtySet, buildEmptyDirtySet, type DirtySet, mergeDirty } from "./dirty-set";
import {
  addEdge,
  patchEdge,
  removeEdge,
  reverseEdge,
  setEdgeRoute,
  unsetEdgeRoute,
  withoutRoutes,
} from "./edge-commands";
import {
  buildIgnoreList,
  buildIgnoreRemoval,
  buildIgnoreSwitches,
  isOtherCall,
  listPlaceIds,
  toIgnoreKey,
  withIgnores,
} from "./ignore";
import { getGroup } from "./lookup";
import { withoutFieldProvenance, withProvenanceRestore } from "./provenance";

import type { Design, Group, IgnoreEntry, LayoutHint, NodeInstance } from "./design";
import type { Command } from "./history";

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

const withoutLayoutHint = (design: Design, nodeId: string): Design =>
  withLayout(
    design,
    Object.fromEntries(Object.entries(design.layout ?? {}).filter(([key]) => key !== nodeId)),
  );

const addNode = (design: Design, command: CommandWithOp<"addNode">): CommandResult => {
  if (design.nodes.some((node) => node.id === command.node.id)) {
    throw new CommandError("addNode", `node \`${command.node.id}\` is already in this design`);
  }

  const withNode: Design = {
    ...design,
    nodes: withInserted(design.nodes, command.node, command.index),
  };

  return {
    design: command.layout ? writeLayout(withNode, command.node.id, command.layout) : withNode,
    dirty: buildDirtySet({ nodes: new Set([command.node.id]) }),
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
    (edge) => edge.from.nodeId === command.nodeId || edge.to.nodeId === command.nodeId,
  );
  const orphanedIds = new Set(orphaned.map((edge) => edge.id));
  const groups = design.groups ?? [];
  const evicted = groups.filter((group) => group.childIds.includes(command.nodeId));

  const withoutNode: Design = {
    ...design,
    nodes: design.nodes.filter((node) => node.id !== command.nodeId),
    edges: design.edges.filter((edge) => !orphanedIds.has(edge.id)),
    ...(design.groups
      ? {
          groups: groups.map((group) => ({
            ...group,
            childIds: group.childIds.filter((child) => child !== command.nodeId),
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
  const dropped = buildIgnoreRemoval(withoutNode, new Set([command.nodeId, ...orphanedIds]));
  restore.push(...dropped.restore);

  return {
    design: withoutLayoutHint(withoutRoutes(dropped.design, orphanedIds), command.nodeId),
    inverse: { op: "batch", label: `restored ${command.nodeId}`, commands: restore },
    dirty: buildDirtySet({
      // The nodes at the far end of each cascaded edge repaint too — their
      // ports are free now. `removeEdge` has always marked both ends; the
      // cascade quietly did not, which would have left a connected-looking
      // port on a node whose neighbour is gone.
      nodes: new Set([
        command.nodeId,
        ...orphaned.flatMap((edge) => [edge.from.nodeId, edge.to.nodeId]),
      ]),
      edges: orphanedIds,
      groups: new Set(evicted.map((group) => group.id)),
    }),
  };
};

const setComponent = (design: Design, command: CommandWithOp<"setComponent">): CommandResult => {
  const node = requireNode(design, "setComponent", command.nodeId);

  return {
    inverse: withProvenanceRestore(node, "componentId", {
      op: "setComponent",
      nodeId: command.nodeId,
      component: node.componentId,
    }),
    design: mapNode(design, command.nodeId, (each) => ({
      ...withoutFieldProvenance(each, "componentId"),
      componentId: command.component,
    })),
    // The ports of a component are its own, so each edge of the node repaints.
    dirty: buildDirtySet({
      nodes: new Set([command.nodeId]),
      edges: new Set(
        design.edges
          .filter(
            (edge) => edge.from.nodeId === command.nodeId || edge.to.nodeId === command.nodeId,
          )
          .map((edge) => edge.id),
      ),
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
    inverse: withProvenanceRestore(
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
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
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
    inverse: withProvenanceRestore(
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
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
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
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

/** An absent entry is a no-op, as an absent key is for `unsetParam`. */
const unsetProvenance = (
  design: Design,
  command: CommandWithOp<"unsetProvenance">,
): CommandResult => {
  const node = requireNode(design, "unsetProvenance", command.nodeId);

  return {
    inverse: withProvenanceRestore(node, command.field, {
      op: "unsetProvenance",
      nodeId: command.nodeId,
      field: command.field,
    }),
    design: mapNode(design, command.nodeId, (each) => withoutFieldProvenance(each, command.field)),
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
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
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
    inverse: withProvenanceRestore(node, "replicas", {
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
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
    inverse:
      previous === undefined
        ? { op: "unsetAutoscale", nodeId: command.nodeId }
        : { op: "setAutoscale", nodeId: command.nodeId, autoscale: previous },
  };
};

/**
 * The solver never reads `observed`, so the dirty set is the node alone: its
 * panel shows the figures, and no edge moves.
 */
const setObserved = (design: Design, command: CommandWithOp<"setObserved">): CommandResult => {
  const previous = requireNode(design, "setObserved", command.nodeId).observed;
  // Sparse: a key with no figure is absent, and a set with no key is absent.
  const stated = Object.fromEntries(
    Object.entries(command.observed).filter(([, figure]) => figure !== undefined),
  );

  return {
    design: mapNode(design, command.nodeId, ({ observed: _replaced, ...node }) =>
      Object.keys(stated).length === 0 ? node : { ...node, observed: stated },
    ),
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
    inverse: { op: "setObserved", nodeId: command.nodeId, observed: previous ?? {} },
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
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
    inverse:
      previous === undefined
        ? { op: "unsetAutoscale", nodeId: command.nodeId }
        : { op: "setAutoscale", nodeId: command.nodeId, autoscale: previous },
  };
};

const setRateLimit = (design: Design, command: CommandWithOp<"setRateLimit">): CommandResult => {
  const node = requireNode(design, "setRateLimit", command.nodeId);
  const previous = node.rateLimitRps;

  return {
    design: mapNode(design, command.nodeId, (each) => ({
      ...withoutFieldProvenance(each, "rateLimitRps"),
      rateLimitRps: command.rateLimitRps,
    })),
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
    inverse: withProvenanceRestore(
      node,
      "rateLimitRps",
      previous === undefined
        ? { op: "unsetRateLimit", nodeId: command.nodeId }
        : { op: "setRateLimit", nodeId: command.nodeId, rateLimitRps: previous },
    ),
  };
};

const unsetRateLimit = (
  design: Design,
  command: CommandWithOp<"unsetRateLimit">,
): CommandResult => {
  const node = requireNode(design, "unsetRateLimit", command.nodeId);
  const previous = node.rateLimitRps;

  return {
    design: mapNode(design, command.nodeId, (each) => {
      const { rateLimitRps: _removed, ...unlimited } = withoutFieldProvenance(each, "rateLimitRps");
      return unlimited;
    }),
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
    inverse: withProvenanceRestore(
      node,
      "rateLimitRps",
      previous === undefined
        ? { op: "unsetRateLimit", nodeId: command.nodeId }
        : { op: "setRateLimit", nodeId: command.nodeId, rateLimitRps: previous },
    ),
  };
};

/**
 * A file can hold an empty name, note or list of owners, and the commands that write one refuse it.
 * The inverse of an edit therefore clears the field, which says the same.
 */
const isStated = <T extends string | string[]>(previous: T | undefined): previous is T =>
  previous !== undefined && [previous].flat().some((each) => each.trim().length > 0);

const toLabelInverse = (nodeId: string, previous: string | undefined): Command =>
  isStated(previous)
    ? { op: "setNodeLabel", nodeId, label: previous }
    : { op: "unsetNodeLabel", nodeId };

/**
 * A node's own name, in force over the component's.
 *
 * Blank is refused rather than treated as a clear: a node labelled `""` draws
 * as an empty line where a name should be, and `unsetNodeLabel` is the
 * operation that already means "no label". Trimmed on the way in, so a stray
 * space is not a second, invisible way to spell the same name — which would
 * make two designs differ in `toCanonicalDesignForm` over nothing a user can
 * see.
 */
const setNodeLabel = (design: Design, command: CommandWithOp<"setNodeLabel">): CommandResult => {
  const previous = requireNode(design, "setNodeLabel", command.nodeId).label;
  const label = command.label.trim();

  if (label.length === 0) {
    throw new CommandError("setNodeLabel", "a label is a name, so it cannot be blank");
  }

  return {
    inverse: toLabelInverse(command.nodeId, previous),
    design: mapNode(design, command.nodeId, (node) => ({ ...node, label })),
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

/**
 * Drops the label, putting the component's name back on the card.
 *
 * The key is removed rather than set to `undefined`, so a set/unset round trip
 * lands on a design deep-equal to the one it started from — `unsetParam`'s rule,
 * and what keeps `toCanonicalDesignForm` from seeing a difference that is not one.
 * A node with no label is a no-op, reachable by replaying a log that clears one
 * twice.
 */
const unsetNodeLabel = (
  design: Design,
  command: CommandWithOp<"unsetNodeLabel">,
): CommandResult => {
  const previous = requireNode(design, "unsetNodeLabel", command.nodeId).label;

  return {
    inverse: toLabelInverse(command.nodeId, previous),
    design: mapNode(design, command.nodeId, (node) => {
      if (node.label === undefined) return node;

      const { label, ...withoutLabel } = node;
      return withoutLabel;
    }),
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

const toNotesInverse = (nodeId: string, previous: string | undefined): Command =>
  isStated(previous)
    ? { op: "setNodeNotes", nodeId, notes: previous }
    : { op: "unsetNodeNotes", nodeId };

/**
 * A node's notes, trimmed at both ends for `setNodeLabel`'s reason. Blank is refused, because
 * `unsetNodeNotes` already means "no notes".
 */
const setNodeNotes = (design: Design, command: CommandWithOp<"setNodeNotes">): CommandResult => {
  const previous = requireNode(design, "setNodeNotes", command.nodeId).notes;
  const notes = command.notes.trim();

  if (notes.length === 0) {
    throw new CommandError("setNodeNotes", "notes cannot be blank: clear them instead");
  }

  return {
    inverse: toNotesInverse(command.nodeId, previous),
    design: mapNode(design, command.nodeId, (node) => ({ ...node, notes })),
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

/** Drops a node's notes. The key goes, so a set and an unset land on the design they started from. */
const unsetNodeNotes = (
  design: Design,
  command: CommandWithOp<"unsetNodeNotes">,
): CommandResult => {
  const previous = requireNode(design, "unsetNodeNotes", command.nodeId).notes;

  return {
    inverse: toNotesInverse(command.nodeId, previous),
    design: mapNode(design, command.nodeId, (node) => {
      if (node.notes === undefined) return node;

      const { notes, ...withoutNotes } = node;
      return withoutNotes;
    }),
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

const toOwnersInverse = (nodeId: string, previous: string[] | undefined): Command =>
  isStated(previous)
    ? { op: "setNodeOwners", nodeId, owners: previous }
    : { op: "unsetNodeOwners", nodeId };

/**
 * Names the owners of a node, which then no longer takes the owners of a group (ADR-048).
 *
 * Each name is trimmed, and a blank or repeated name is dropped, for `setNodeLabel`'s reason: a
 * difference nobody can see must not make two designs compare as different. An empty list is
 * refused, because `unsetNodeOwners` already means "no owners of its own".
 */
const setNodeOwners = (design: Design, command: CommandWithOp<"setNodeOwners">): CommandResult => {
  const previous = requireNode(design, "setNodeOwners", command.nodeId).owners;
  const trimmedOwners = command.owners.map((owner) => owner.trim()).filter(Boolean);
  const owners = [...new Set(trimmedOwners)];

  if (owners.length === 0) {
    throw new CommandError("setNodeOwners", "a node needs one owner at least, or none of its own");
  }

  return {
    inverse: toOwnersInverse(command.nodeId, previous),
    design: mapNode(design, command.nodeId, (node) => ({ ...node, owners })),
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

/** Drops a node's own owners, so that it takes those of the nearest group that names some. */
const unsetNodeOwners = (
  design: Design,
  command: CommandWithOp<"unsetNodeOwners">,
): CommandResult => {
  const previous = requireNode(design, "unsetNodeOwners", command.nodeId).owners;

  return {
    inverse: toOwnersInverse(command.nodeId, previous),
    design: mapNode(design, command.nodeId, (node) => {
      if (node.owners === undefined) return node;

      const { owners, ...withoutOwners } = node;
      return withoutOwners;
    }),
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

const setGroup = (design: Design, command: CommandWithOp<"setGroup">): CommandResult => {
  const { group } = command;
  const groups = design.groups ?? [];
  const isNode = (id: string) => design.nodes.some((node) => node.id === id);

  group.childIds.forEach((child) => {
    if (isNode(child) || groups.some((candidate) => candidate.id === child)) return;
    throw new CommandError(
      "setGroup",
      `\`${group.id}\` claims a child \`${child}\` that is not in this design`,
    );
  });

  if (group.parentId && !groups.some((candidate) => candidate.id === group.parentId)) {
    throw new CommandError(
      "setGroup",
      `\`${group.id}\` names a parent \`${group.parentId}\` that is not in this design`,
    );
  }

  const existing = getGroup(design, group.id);
  const before = existing?.childIds ?? [];
  // A node draws differently inside a box than outside one, so anything that
  // joined or left repaints even though nothing about it changed.
  const moved = [
    ...group.childIds.filter((child) => !before.includes(child)),
    ...before.filter((child) => !group.childIds.includes(child)),
  ];

  return {
    design: {
      ...design,
      groups: existing
        ? groups.map((candidate) => (candidate.id === group.id ? group : candidate))
        : withInserted(groups, group, command.index),
    },
    dirty: buildDirtySet({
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
    dirty: buildEmptyDirtySet(),
    inverse: { op: "setTitle", title: design.title },
  };
};

/** No node draws the list, so nothing is dirty: the issues are read from the design again. */
const setIgnore = (design: Design, command: CommandWithOp<"setIgnore">): CommandResult => {
  const { rule, at, between, isIgnored, isRestore = false } = command;
  const entry: IgnoreEntry = at === undefined ? { rule } : { rule, at };
  const isMissingPlace = at !== undefined && !listPlaceIds(design).has(at);
  const isRefused = isIgnored && !isRestore && isMissingPlace;
  if (isRefused) {
    throw new CommandError("setIgnore", `no node and no edge is \`${at}\``);
  }

  const hasMoved = at !== undefined && between !== undefined && isOtherCall(design, at, between);
  if (isIgnored && hasMoved) {
    throw new CommandError("setIgnore", `the call \`${at}\` goes between other nodes now`);
  }

  const before = design.ignore ?? [];
  const next = isIgnored
    ? buildIgnoreList([...before, entry])
    : before.filter((each) => toIgnoreKey(each) !== toIgnoreKey(entry));
  return {
    design: withIgnores(design, next),
    dirty: buildEmptyDirtySet(),
    inverse: {
      op: "batch",
      label: "restored the ignored rules",
      commands: buildIgnoreSwitches(next, before),
    },
  };
};

/**
 * Trimmed, and a blank description takes the key out, and `meta` with it when nothing else is
 * in it: a design says what a person wrote, and no more. No node draws it.
 */
const setDescription = (
  design: Design,
  command: CommandWithOp<"setDescription">,
): CommandResult => {
  const description = command.description.trim();
  const { meta = {}, ...rest } = design;
  const { description: previous = "", ...otherMeta } = meta;
  const nextMeta = description === "" ? otherMeta : { ...otherMeta, description };

  return {
    design: Object.keys(nextMeta).length === 0 ? rest : { ...rest, meta: nextMeta },
    dirty: buildEmptyDirtySet(),
    inverse: { op: "setDescription", description: previous },
  };
};

/**
 * Deleting a group deletes nothing else — its children stay in the design,
 * only ungrouped. Organisational rather than structural, so unlike a removed
 * node's edges there is no invalid state to cascade away from.
 *
 * A group can reference another as a `childIds` entry or by naming it
 * `parentId`, and both need clearing here.
 */
const removeGroup = (design: Design, command: CommandWithOp<"removeGroup">): CommandResult => {
  const removed = requireGroup(design, "removeGroup", command.groupId);
  const groups = design.groups ?? [];

  const evicted = groups.filter((group) => group.childIds.includes(command.groupId));
  const reparented = groups.filter((group) => group.parentId === command.groupId);

  const withoutDeletedGroup = (group: Group): Group => {
    const evictedChildren = group.childIds.includes(command.groupId)
      ? { ...group, childIds: group.childIds.filter((child) => child !== command.groupId) }
      : group;

    if (evictedChildren.parentId !== command.groupId) return evictedChildren;
    const reparentedToTop = { ...evictedChildren };
    delete reparentedToTop.parentId;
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
    dirty: buildDirtySet({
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
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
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
    design: withoutLayoutHint(design, command.nodeId),
    dirty: buildDirtySet({ nodes: new Set([command.nodeId]) }),
    inverse: previous
      ? { op: "move", nodeId: command.nodeId, to: previous }
      : { op: "unsetLayout", nodeId: command.nodeId },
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
    case "setComponent":
      return setComponent(design, command);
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
    case "setRateLimit":
      return setRateLimit(design, command);
    case "unsetRateLimit":
      return unsetRateLimit(design, command);
    case "setObserved":
      return setObserved(design, command);
    case "setNodeLabel":
      return setNodeLabel(design, command);
    case "unsetNodeLabel":
      return unsetNodeLabel(design, command);
    case "setNodeNotes":
      return setNodeNotes(design, command);
    case "unsetNodeNotes":
      return unsetNodeNotes(design, command);
    case "setNodeOwners":
      return setNodeOwners(design, command);
    case "unsetNodeOwners":
      return unsetNodeOwners(design, command);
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
    case "setDescription":
      return setDescription(design, command);
    case "setIgnore":
      return setIgnore(design, command);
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
    { design, dirty: buildDirtySet({}), inverses: [] },
  );

  return {
    design: folded.design,
    dirty: folded.dirty,
    inverse: { op: "batch", label, commands: folded.inverses },
  };
}
