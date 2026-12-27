import {
  CommandError,
  type CommandResult,
  type CommandWithOp,
  requireEdge,
  requireNode,
  withInserted,
} from "./command-result";
import { type Design, Edge, type EdgePatch, type EdgeRoute } from "./design";
import { buildDirtySet, buildEdgeDirtySet } from "./dirty-set";
import { buildIgnoreRemoval, buildMovedCallIgnoreRemoval } from "./ignore";
import { buildProvenanceClearingPatch, withoutEntries } from "./provenance";

import type { Command } from "./history";

/**
 * The design without these edges' routes, and with no `routes` key once none is left:
 * an empty `routes: {}` is a section that says nothing, and the format writes no key
 * for no routes.
 */
export const withoutRoutes = (design: Design, edgeIds: ReadonlySet<string>): Design => {
  const routes = Object.fromEntries(
    Object.entries(design.routes ?? {}).filter(([edgeId]) => !edgeIds.has(edgeId)),
  );
  if (Object.keys(routes).length > 0) return { ...design, routes };

  const designWithoutRoutes = { ...design };
  delete designWithoutRoutes.routes;
  return designWithoutRoutes;
};

export const addEdge = (design: Design, command: CommandWithOp<"addEdge">): CommandResult => {
  if (design.edges.some((edge) => edge.id === command.edge.id)) {
    throw new CommandError("addEdge", `edge \`${command.edge.id}\` is already in this design`);
  }

  requireNode(design, "addEdge", command.edge.from.nodeId);
  requireNode(design, "addEdge", command.edge.to.nodeId);

  return {
    design: { ...design, edges: withInserted(design.edges, command.edge, command.index) },
    dirty: buildEdgeDirtySet(command.edge),
    inverse: { op: "removeEdge", edgeId: command.edge.id },
  };
};

export const removeEdge = (design: Design, command: CommandWithOp<"removeEdge">): CommandResult => {
  const edge = requireEdge(design, "removeEdge", command.edgeId);
  const route = design.routes?.[command.edgeId];
  const restored: Command = {
    op: "addEdge",
    edge,
    index: design.edges.findIndex((candidate) => candidate.id === command.edgeId),
  };
  const dropped = buildIgnoreRemoval(
    { ...design, edges: design.edges.filter((candidate) => candidate.id !== command.edgeId) },
    new Set([command.edgeId]),
  );
  const restoring: Command[] = [
    ...(route ? [{ op: "setEdgeRoute", edgeId: command.edgeId, route } as const] : []),
    ...dropped.restore,
  ];

  return {
    design: withoutRoutes(dropped.design, new Set([command.edgeId])),
    dirty: buildEdgeDirtySet(edge),
    inverse:
      restoring.length === 0
        ? restored
        : { op: "batch", label: `restored ${command.edgeId}`, commands: [restored, ...restoring] },
  };
};

/** The keys a patch names but leaves empty — an explicit request to clear. */
const buildClearedKeys = (patch: EdgePatch): Set<string> =>
  new Set(
    Object.entries(patch)
      .filter(([, value]) => value === undefined)
      .map(([key]) => key),
  );

const withoutKeys = (edge: Edge, keys: Set<string>): Record<string, unknown> =>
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
const withPatch = (edge: Edge, patch: EdgePatch): Edge => {
  const result = Edge.safeParse({ ...withoutKeys(edge, buildClearedKeys(patch)), ...setBy(patch) });

  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `\`${issue.path.join(".")}\`: ${issue.message}`)
      .join("; ");
    throw new CommandError("patchEdge", `the patch would leave this edge invalid — ${detail}`);
  }

  return result.data;
};

export const patchEdge = (design: Design, command: CommandWithOp<"patchEdge">): CommandResult => {
  const edge = requireEdge(design, "patchEdge", command.edgeId);

  // An id is the edge's identity in the history log. Rewriting it here would
  // leave every earlier entry pointing at nothing.
  if ("id" in command.patch && command.patch.id !== edge.id) {
    throw new CommandError("patchEdge", "an edge id cannot be patched, only its fields");
  }

  const patch = buildProvenanceClearingPatch(edge, command.patch);
  const next = withPatch(edge, patch);
  requireNode(design, "patchEdge", next.from.nodeId);
  requireNode(design, "patchEdge", next.to.nodeId);

  // The same keys carrying what they held before. A key the edge did not have
  // reads back as `undefined`, which `clearedBy` treats as "clear it", so a
  // patch that ADDED a field inverts to one that removes it with no special case.
  const before: Record<string, unknown> = Object.fromEntries(Object.entries(edge));
  const restore = Object.fromEntries(
    Object.keys(patch).map((key) => [key, before[key]]),
  ) as EdgePatch;

  const patched: Design = {
    ...design,
    edges: design.edges.map((candidate) => (candidate.id === command.edgeId ? next : candidate)),
  };
  const isMoved = next.from.nodeId !== edge.from.nodeId || next.to.nodeId !== edge.to.nodeId;
  const dropped = isMoved
    ? buildMovedCallIgnoreRemoval(patched, command.edgeId)
    : { design: patched, restore: [] };
  const undoPatch: Command = { op: "patchEdge", edgeId: command.edgeId, patch: restore };

  return {
    design: dropped.design,
    // Rewiring dirties four nodes, not two: the ends it left as well as the
    // ends it arrived at.
    dirty: buildEdgeDirtySet(edge, next),
    inverse:
      dropped.restore.length === 0
        ? undoPatch
        : {
            op: "batch",
            label: `restored ${command.edgeId}`,
            commands: [undoPatch, ...dropped.restore],
          },
  };
};

/**
 * How an edge is drawn. `layout`'s pair, one sidecar over.
 *
 * A route is not semantic — `toCanonicalDesignForm` drops it with `layout` — so
 * this dirties the EDGE for redraw and changes nothing a diff would report.
 */
export const setEdgeRoute = (
  design: Design,
  command: CommandWithOp<"setEdgeRoute">,
): CommandResult => {
  requireEdge(design, "setEdgeRoute", command.edgeId);
  const previous = design.routes?.[command.edgeId];

  return {
    design: { ...design, routes: { ...design.routes, [command.edgeId]: command.route } },
    dirty: buildDirtySet({ edges: new Set([command.edgeId]) }),
    // No previous route means the generator owned this edge, and putting it
    // back means removing the key rather than pinning the shape it happened to
    // have — the same reasoning `move` gives for `unsetLayout`.
    inverse: previous
      ? { op: "setEdgeRoute", edgeId: command.edgeId, route: previous }
      : { op: "unsetEdgeRoute", edgeId: command.edgeId },
  };
};

/** `setEdgeRoute`'s inverse for an edge the generator still owned. */
export const unsetEdgeRoute = (
  design: Design,
  command: CommandWithOp<"unsetEdgeRoute">,
): CommandResult => {
  requireEdge(design, "unsetEdgeRoute", command.edgeId);
  const previous = design.routes?.[command.edgeId];

  return {
    design: withoutRoutes(design, new Set([command.edgeId])),
    dirty: buildDirtySet({ edges: new Set([command.edgeId]) }),
    inverse: previous
      ? { op: "setEdgeRoute", edgeId: command.edgeId, route: previous }
      : { op: "unsetEdgeRoute", edgeId: command.edgeId },
  };
};

export const reverseEdge = (
  design: Design,
  command: CommandWithOp<"reverseEdge">,
): CommandResult => {
  const edge = requireEdge(design, "reverseEdge", command.edgeId);
  const route = design.routes?.[command.edgeId];
  const reversedRoute: EdgeRoute | undefined = route
    ? {
        ...(route.to ? { from: route.to } : {}),
        ...(route.from ? { to: route.from } : {}),
        ...(route.waypoints ? { waypoints: [...route.waypoints].reverse() } : {}),
      }
    : undefined;

  const { provenance, ...unmarked } = edge;
  const keptProvenance = withoutEntries(provenance, ["from", "to"]);
  const reversed: Edge = {
    ...unmarked,
    ...(keptProvenance ? { provenance: keptProvenance } : {}),
    from: { nodeId: edge.to.nodeId },
    to: { nodeId: edge.from.nodeId },
  };
  const isLosingAnEntry = provenance?.from !== undefined || provenance?.to !== undefined;
  const isLosingAPort = edge.from.port !== undefined || edge.to.port !== undefined;
  const lost: EdgePatch = {
    ...(isLosingAPort && { from: edge.from, to: edge.to }),
    ...(provenance && { provenance }),
  };
  const swapBack: Command = { op: "reverseEdge", edgeId: command.edgeId };

  const dropped = buildMovedCallIgnoreRemoval(
    {
      ...design,
      edges: design.edges.map((each) => (each.id === command.edgeId ? reversed : each)),
      ...(reversedRoute ? { routes: { ...design.routes, [command.edgeId]: reversedRoute } } : {}),
    },
    command.edgeId,
  );
  const restoring: Command[] = [
    ...(isLosingAnEntry || isLosingAPort
      ? [{ op: "patchEdge", edgeId: command.edgeId, patch: lost } as const]
      : []),
    ...dropped.restore,
  ];

  return {
    design: dropped.design,
    dirty: buildDirtySet({
      edges: new Set([command.edgeId]),
      nodes: new Set([edge.from.nodeId, edge.to.nodeId]),
    }),
    inverse:
      restoring.length === 0
        ? swapBack
        : { op: "batch", label: `restored ${command.edgeId}`, commands: [swapBack, ...restoring] },
  };
};
