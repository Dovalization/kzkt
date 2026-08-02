import {
  type Command,
  Edge,
  type EdgePatch,
  type LayoutHint,
  type NodeInstance,
  type Scene,
} from "./schema";

/**
 * Which objects the renderer has to repaint.
 *
 * Derived here rather than diffed afterwards because the reducer already knows
 * — it just touched them — whereas a diff would rediscover it by walking two
 * whole scenes and comparing.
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
  containers: Set<string>;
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
  scene: Scene;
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
  containers: parts.containers ?? new Set(),
});

export const emptyDirty = (): DirtySet => dirtySet({});

/** Everything in a scene, for when a whole document arrives at once. */
export const wholeSceneDirty = (scene: Scene): DirtySet =>
  dirtySet({
    nodes: new Set(scene.nodes.map((node) => node.id)),
    edges: new Set(scene.edges.map((edge) => edge.id)),
    containers: new Set((scene.containers ?? []).map((container) => container.id)),
  });

export const mergeDirty = (left: DirtySet, right: DirtySet): DirtySet => ({
  nodes: new Set([...left.nodes, ...right.nodes]),
  edges: new Set([...left.edges, ...right.edges]),
  containers: new Set([...left.containers, ...right.containers]),
});

const requireNode = (scene: Scene, op: Command["op"], nodeId: string): NodeInstance => {
  const node = scene.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) throw new CommandError(op, `this scene has no node \`${nodeId}\``);
  return node;
};

const requireEdge = (scene: Scene, op: Command["op"], edgeId: string): Edge => {
  const edge = scene.edges.find((candidate) => candidate.id === edgeId);
  if (!edge) throw new CommandError(op, `this scene has no edge \`${edgeId}\``);
  return edge;
};

const mapNode = (
  scene: Scene,
  nodeId: string,
  update: (node: NodeInstance) => NodeInstance,
): Scene => ({
  ...scene,
  nodes: scene.nodes.map((node) => (node.id === nodeId ? update(node) : node)),
});

/**
 * An empty `layout` record and an absent one describe the same scene, and only
 * one of them is tidy: deleting the last positioned node should hand back the
 * scene you started with, not one carrying an empty husk.
 */
const withLayout = (scene: Scene, layout: Record<string, LayoutHint>): Scene => {
  if (Object.keys(layout).length > 0) return { ...scene, layout };
  const withoutLayout = { ...scene };
  delete withoutLayout.layout;
  return withoutLayout;
};

const writeLayout = (scene: Scene, nodeId: string, hint: LayoutHint): Scene =>
  withLayout(scene, { ...scene.layout, [nodeId]: hint });

const eraseLayout = (scene: Scene, nodeId: string): Scene =>
  withLayout(
    scene,
    Object.fromEntries(Object.entries(scene.layout ?? {}).filter(([key]) => key !== nodeId)),
  );

const addNode = (scene: Scene, command: CommandOf<"addNode">): CommandResult => {
  if (scene.nodes.some((node) => node.id === command.node.id)) {
    throw new CommandError("addNode", `node \`${command.node.id}\` is already in this scene`);
  }

  const withNode: Scene = { ...scene, nodes: [...scene.nodes, command.node] };

  return {
    scene: command.layout ? writeLayout(withNode, command.node.id, command.layout) : withNode,
    dirty: dirtySet({ nodes: new Set([command.node.id]) }),
  };
};

/**
 * Deleting a node deletes its edges with it.
 *
 * An edge whose endpoint is gone does not make a lesser scene, it makes an
 * invalid one — `findIntegrityProblems` rejects it — so the alternative to
 * cascading is not "keep the edges", it is "refuse the delete".
 *
 * Putting them back is undo's problem, and undo replays the log from a
 * snapshot instead of inverting operations, so the cascade needs no inverse.
 * Under inverse-op undo this command would have to carry the edges it
 * swallowed, which is exactly the bookkeeping replay avoids.
 */
const removeNode = (scene: Scene, command: CommandOf<"removeNode">): CommandResult => {
  requireNode(scene, "removeNode", command.nodeId);

  const orphaned = scene.edges.filter(
    (edge) => edge.from.node === command.nodeId || edge.to.node === command.nodeId,
  );
  const orphanedIds = new Set(orphaned.map((edge) => edge.id));
  const containers = scene.containers ?? [];
  const evicted = containers.filter((container) => container.children.includes(command.nodeId));

  const withoutNode: Scene = {
    ...scene,
    nodes: scene.nodes.filter((node) => node.id !== command.nodeId),
    edges: scene.edges.filter((edge) => !orphanedIds.has(edge.id)),
    ...(scene.containers
      ? {
          containers: containers.map((container) => ({
            ...container,
            children: container.children.filter((child) => child !== command.nodeId),
          })),
        }
      : {}),
  };

  return {
    scene: eraseLayout(withoutNode, command.nodeId),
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
      containers: new Set(evicted.map((container) => container.id)),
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
const setParam = (scene: Scene, command: CommandOf<"setParam">): CommandResult => {
  requireNode(scene, "setParam", command.nodeId);

  return {
    scene: mapNode(scene, command.nodeId, (node) => ({
      ...node,
      params: { ...node.params, [command.key]: command.value },
    })),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

const setReplicas = (scene: Scene, command: CommandOf<"setReplicas">): CommandResult => {
  requireNode(scene, "setReplicas", command.nodeId);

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
    scene: mapNode(scene, command.nodeId, (node) => ({ ...node, replicas: command.replicas })),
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

const addEdge = (scene: Scene, command: CommandOf<"addEdge">): CommandResult => {
  if (scene.edges.some((edge) => edge.id === command.edge.id)) {
    throw new CommandError("addEdge", `edge \`${command.edge.id}\` is already in this scene`);
  }

  requireNode(scene, "addEdge", command.edge.from.node);
  requireNode(scene, "addEdge", command.edge.to.node);

  return {
    scene: { ...scene, edges: [...scene.edges, command.edge] },
    dirty: edgeDirty(command.edge),
  };
};

const removeEdge = (scene: Scene, command: CommandOf<"removeEdge">): CommandResult => {
  const edge = requireEdge(scene, "removeEdge", command.edgeId);

  return {
    scene: { ...scene, edges: scene.edges.filter((candidate) => candidate.id !== command.edgeId) },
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

const patchEdge = (scene: Scene, command: CommandOf<"patchEdge">): CommandResult => {
  const edge = requireEdge(scene, "patchEdge", command.edgeId);

  // An id is the edge's identity in the history log. Rewriting it here would
  // leave every earlier entry pointing at nothing.
  if ("id" in command.patch && command.patch.id !== edge.id) {
    throw new CommandError("patchEdge", "an edge id cannot be patched, only its fields");
  }

  const next = patched(edge, command.patch);
  requireNode(scene, "patchEdge", next.from.node);
  requireNode(scene, "patchEdge", next.to.node);

  return {
    scene: {
      ...scene,
      edges: scene.edges.map((candidate) => (candidate.id === command.edgeId ? next : candidate)),
    },
    // Rewiring dirties four nodes, not two: the ends it left as well as the
    // ends it arrived at.
    dirty: edgeDirty(edge, next),
  };
};

const setContainer = (scene: Scene, command: CommandOf<"setContainer">): CommandResult => {
  const { container } = command;
  const containers = scene.containers ?? [];
  const isNode = (id: string) => scene.nodes.some((node) => node.id === id);

  container.children.forEach((child) => {
    if (isNode(child) || containers.some((candidate) => candidate.id === child)) return;
    throw new CommandError(
      "setContainer",
      `\`${container.id}\` claims a child \`${child}\` that is not in this scene`,
    );
  });

  if (container.parent && !containers.some((candidate) => candidate.id === container.parent)) {
    throw new CommandError(
      "setContainer",
      `\`${container.id}\` names a parent \`${container.parent}\` that is not in this scene`,
    );
  }

  const existing = containers.find((candidate) => candidate.id === container.id);
  const before = existing?.children ?? [];
  // A node draws differently inside a box than outside one, so anything that
  // joined or left repaints even though nothing about it changed.
  const moved = [
    ...container.children.filter((child) => !before.includes(child)),
    ...before.filter((child) => !container.children.includes(child)),
  ];

  return {
    scene: {
      ...scene,
      containers: existing
        ? containers.map((candidate) => (candidate.id === container.id ? container : candidate))
        : [...containers, container],
    },
    dirty: dirtySet({
      nodes: new Set(moved.filter(isNode)),
      containers: new Set([container.id, ...moved.filter((child) => !isNode(child))]),
    }),
  };
};

/**
 * The one command whose effect is outside the content hash but inside the dirty
 * set. Identity and repaint are different questions — nudging a node four
 * pixels changes what is on screen without changing what was designed — and
 * `move` is where the two answers disagree.
 */
const move = (scene: Scene, command: CommandOf<"move">): CommandResult => {
  requireNode(scene, "move", command.nodeId);

  return {
    scene: writeLayout(scene, command.nodeId, command.to),
    dirty: dirtySet({ nodes: new Set([command.nodeId]) }),
  };
};

/**
 * A batch is all-or-nothing, and gets that for free from purity: a command that
 * throws halfway leaves the caller holding the scene it passed in, because
 * nothing was ever mutated. The same guarantee costs a rollback path in a
 * design that edits in place.
 */
const batch = (scene: Scene, command: CommandOf<"batch">): CommandResult =>
  command.commands.reduce<CommandResult>(
    (accumulated, next) => {
      const result = applyCommand(accumulated.scene, next);
      return { scene: result.scene, dirty: mergeDirty(accumulated.dirty, result.dirty) };
    },
    { scene, dirty: dirtySet({}) },
  );

/**
 * Apply one command to a scene and hand back a new one.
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
export function applyCommand(scene: Scene, command: Command): CommandResult {
  switch (command.op) {
    case "addNode":
      return addNode(scene, command);
    case "removeNode":
      return removeNode(scene, command);
    case "setParam":
      return setParam(scene, command);
    case "setReplicas":
      return setReplicas(scene, command);
    case "addEdge":
      return addEdge(scene, command);
    case "removeEdge":
      return removeEdge(scene, command);
    case "patchEdge":
      return patchEdge(scene, command);
    case "setContainer":
      return setContainer(scene, command);
    case "move":
      return move(scene, command);
    case "batch":
      return batch(scene, command);
  }
}

/** Fold a sequence onto a scene. Replay, and therefore undo, is this call. */
export function applyCommands(scene: Scene, commands: readonly Command[]): CommandResult {
  return commands.reduce<CommandResult>(
    (accumulated, command) => {
      const result = applyCommand(accumulated.scene, command);
      return { scene: result.scene, dirty: mergeDirty(accumulated.dirty, result.dirty) };
    },
    { scene, dirty: dirtySet({}) },
  );
}
