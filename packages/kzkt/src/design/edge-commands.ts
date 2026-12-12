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

/**
 * Deleting an edge deletes its route with it, and the inverse puts both back. A route
 * left behind names an edge the design does not have. F1 in the Phase 52 record.
 */
export const removeEdge = (design: Design, command: CommandWithOp<"removeEdge">): CommandResult => {
  const edge = requireEdge(design, "removeEdge", command.edgeId);
  const route = design.routes?.[command.edgeId];
  const restored: Command = {
    op: "addEdge",
    edge,
    index: design.edges.findIndex((candidate) => candidate.id === command.edgeId),
  };

  return {
    design: withoutRoutes(
      { ...design, edges: design.edges.filter((candidate) => candidate.id !== command.edgeId) },
      new Set([command.edgeId]),
    ),
    dirty: buildEdgeDirtySet(edge),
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

  return {
    design: {
      ...design,
      edges: design.edges.map((candidate) => (candidate.id === command.edgeId ? next : candidate)),
    },
    // Rewiring dirties four nodes, not two: the ends it left as well as the
    // ends it arrived at.
    dirty: buildEdgeDirtySet(edge, next),
    inverse: { op: "patchEdge", edgeId: command.edgeId, patch: restore },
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
  const swapBack: Command = { op: "reverseEdge", edgeId: command.edgeId };

  return {
    design: {
      ...design,
      edges: design.edges.map((each) => (each.id === command.edgeId ? reversed : each)),
      ...(reversedRoute ? { routes: { ...design.routes, [command.edgeId]: reversedRoute } } : {}),
    },
    dirty: buildDirtySet({
      edges: new Set([command.edgeId]),
      nodes: new Set([edge.from.nodeId, edge.to.nodeId]),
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
