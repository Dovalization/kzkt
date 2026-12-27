import { applyCommand } from "kzkt/design/commands";
import { Command as CommandSchema } from "kzkt/design/history";
import { describe, expect, it } from "vitest";

import type { Design, Edge, Group, NodeInstance } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * Phase 15's central property: apply a command, apply its inverse, and land on
 * a design deep-equal to the one you started from — per command, not in
 * aggregate, because an aggregate check passes while two errors cancel.
 *
 * `toStrictEqual` rather than `toEqual` throughout, deliberately. The
 * distinctions that matter most here are exactly the ones `toEqual` forgives:
 * `params: {}` where `params` was absent, and a `layout` key that came back
 * fixed when it should have gone. Both are "equivalent" designs and neither is
 * the same design — the first changes `toCanonicalDesignForm`, so undo would move
 * what the diff and the solve cache both treat as the document's identity.
 */

const node = (id: string, extra: Partial<NodeInstance> = {}): NodeInstance => ({
  id,
  componentId: "app-server",
  replicas: 1,
  ...extra,
});

const edge = (id: string, from: string, to: string): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: { byRequestClass: { default: 1 } },
});

const group = (id: string, children: string[], extra: Partial<Group> = {}): Group => ({
  id,
  label: id,
  tags: [],
  childIds: children,
  ...extra,
});

const design = (parts: Partial<Design> = {}): Design => ({
  title: "Chain",
  nodes: [node("api"), node("db")],
  edges: [edge("api-db", "api", "db")],
  ...parts,
});

/** Apply, invert, and hand back what you ended up with. */
const roundTrip = (start: Design, command: Command): Design => {
  const forward = applyCommand(start, command);
  return applyCommand(forward.design, forward.inverse).design;
};

/** Which ops the cases below actually exercise — see the coverage test. */
const roundTripped = new Set<Command["op"]>();

/**
 * `toStrictEqual` on the whole design, which is the strongest form of this and
 * the one the milestone asks for.
 *
 * It survives array ORDER, which an earlier draft of these tests had to give up
 * on: the inverses carry an `index` so a restored node, edge or group goes back
 * where it was. That is not pedantry about object shape — `buildPlacedNodes` falls
 * back to `getFallbackPosition(index)` for a node with no layout hint, and every
 * node in an imported design is unpositioned, so appending on restore visibly
 * reshuffles the board.
 *
 * It also catches the two absences `toEqual` forgives and this phase turns on:
 * `params: {}` where `params` was gone, and a `layout` key that came back
 * fixed when the node had never been fixed.
 */
const itRoundTrips = (what: string, start: Design, command: Command) => {
  roundTripped.add(command.op);
  it(what, () => {
    expect(roundTrip(start, command)).toStrictEqual(start);

    /*
     * And that the schema knows this arm exists.
     *
     * `Command` is a `z.lazy` annotated as `z.ZodType<Command>`, which types the
     * RESULT without checking the members — so an arm added to the union with no
     * schema beside it compiles, dispatches, undoes and relays, then dies at the
     * Server Action that re-parses history before writing. That failure surfaces
     * as a swallowed autosave warning and nothing else: the edit stays on screen,
     * feels saved, and is gone on reload.
     *
     * Asserted here because this file already holds a sample of every op and a
     * guard that says so — the corpus for one question is the corpus for both.
     */
    expect(CommandSchema.safeParse(command).success).toBe(true);
  });
};

describe("every command's inverse round-trips", () => {
  itRoundTrips("addNode", design(), { op: "addNode", node: node("cache") });

  itRoundTrips("setTitle", design(), { op: "setTitle", title: "Payments path" });

  itRoundTrips("setDescription", design(), { op: "setDescription", description: "What for." });
  itRoundTrips(
    "setDescription that takes the text out",
    { ...design(), meta: { description: "What for.", author: "Ada" } },
    { op: "setDescription", description: "" },
  );

  itRoundTrips("setIgnore", design(), {
    op: "setIgnore",
    rule: "call.without-timeout",
    at: "api-db",
    isIgnored: true,
  });
  itRoundTrips(
    "setIgnore that takes the list out",
    { ...design(), ignore: [{ rule: "cache.is-the-store" }] },
    { op: "setIgnore", rule: "cache.is-the-store", isIgnored: false },
  );
  itRoundTrips(
    "setIgnore that takes the places of a rule under the whole design",
    {
      ...design(),
      ignore: [
        { rule: "cache.is-the-store", at: "api" },
        { rule: "cache.is-the-store", at: "db" },
      ],
    },
    { op: "setIgnore", rule: "cache.is-the-store", isIgnored: true },
  );

  // The inverse restores the OLD title, so a rename that only changes case or
  // whitespace still has to come back exactly -- `toStrictEqual` on the whole
  // design is what catches a trim leaking into the value being restored.
  itRoundTrips("setTitle to a name differing only in space", design(), {
    op: "setTitle",
    title: "  Chain  ",
  });

  itRoundTrips("addNode carrying a layout hint", design(), {
    op: "addNode",
    node: node("cache"),
    layout: { x: 10, y: 20 },
  });

  itRoundTrips(
    "removeNode with no edges and no group",
    design({ nodes: [node("lonely")], edges: [] }),
    {
      op: "removeNode",
      nodeId: "lonely",
    },
  );

  /**
   * The heavy one `removeNode`'s own comment warned about: a node sitting in a
   * group AND wired at both ends. Its inverse has to bring back the node, both
   * edges and the group membership — at the same position in `children`, which
   * is why the inverse restores whole groups rather than re-inserting a child.
   */
  itRoundTrips(
    "removeNode with edges at both ends and a group membership",
    design({
      nodes: [node("client"), node("api"), node("db")],
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
      groups: [group("tier", ["client", "api", "db"])],
      layout: { api: { x: 5, y: 5 } },
    }),
    { op: "removeNode", nodeId: "api" },
  );

  itRoundTrips(
    "removeNode whose edges have routes",
    design({
      nodes: [node("client"), node("api"), node("db")],
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
      routes: {
        "client-api": { to: { side: "left", slot: 2 } },
        "api-db": { from: { side: "right" } },
      },
    }),
    { op: "removeNode", nodeId: "api" },
  );

  itRoundTrips(
    "setParam over a value that was already there",
    design({ nodes: [node("api", { params: { concurrency: 64 } }), node("db")] }),
    {
      op: "setParam",
      nodeId: "api",
      key: "concurrency",
      value: 256,
    },
  );

  // The case the whole `unsetParam` command exists for: the key was not there,
  // so the inverse has to remove it rather than write a default back.
  itRoundTrips("setParam on a key that was absent", design(), {
    op: "setParam",
    nodeId: "api",
    key: "concurrency",
    value: 256,
  });

  itRoundTrips(
    "setParam on a node that already has other params",
    design({ nodes: [node("api", { params: { serviceTimeMs: 40 } }), node("db")] }),
    { op: "setParam", nodeId: "api", key: "concurrency", value: 256 },
  );

  itRoundTrips(
    "unsetParam on the only key, which removes `params` entirely",
    design({ nodes: [node("api", { params: { concurrency: 64 } }), node("db")] }),
    { op: "unsetParam", nodeId: "api", key: "concurrency" },
  );

  itRoundTrips("unsetParam on a key that is not there", design(), {
    op: "unsetParam",
    nodeId: "api",
    key: "concurrency",
  });

  itRoundTrips("setReplicas", design(), { op: "setReplicas", nodeId: "api", replicas: 9 });

  const marked = design({
    nodes: [node("api", { provenance: { replicas: { source: "assumed" } } }), node("db")],
  });

  itRoundTrips("setReplicas over a count that the import assumed", marked, {
    op: "setReplicas",
    nodeId: "api",
    replicas: 9,
  });

  itRoundTrips("setComponent", design(), {
    op: "setComponent",
    nodeId: "api",
    component: "worker",
  });

  itRoundTrips(
    "setComponent over a component that the import assumed",
    design({
      nodes: [node("api", { provenance: { component: { source: "assumed" } } }), node("db")],
    }),
    { op: "setComponent", nodeId: "api", component: "cache" },
  );

  itRoundTrips("setProvenance on a field with no entry", design(), {
    op: "setProvenance",
    nodeId: "api",
    field: "concurrency",
    source: "measured",
  });

  itRoundTrips("setProvenance over a different source", marked, {
    op: "setProvenance",
    nodeId: "api",
    field: "replicas",
    source: "measured",
  });

  itRoundTrips("unsetProvenance", marked, {
    op: "unsetProvenance",
    nodeId: "api",
    field: "replicas",
  });

  itRoundTrips("unsetProvenance on a field with no entry", design(), {
    op: "unsetProvenance",
    nodeId: "api",
    field: "replicas",
  });

  itRoundTrips("setObserved over a node with no figures", design(), {
    op: "setObserved",
    nodeId: "api",
    observed: { rps: 8.75, latencyP99Ms: 95.9 },
  });

  itRoundTrips(
    "setObserved with an empty set, which removes the figures",
    design({ nodes: [node("api", { observed: { rps: 8.75, latencyP50Ms: 12.5 } }), node("db")] }),
    { op: "setObserved", nodeId: "api", observed: {} },
  );

  // Onto a fixed fleet, so the inverse has to REMOVE the key rather than write
  // a policy the document never had — the case `unsetAutoscale` exists for.
  itRoundTrips("setAutoscale over a fixed fleet", design(), {
    op: "setAutoscale",
    nodeId: "api",
    autoscale: { maxReplicas: 24 },
  });

  itRoundTrips(
    "setAutoscale over a policy that was already there",
    design({ nodes: [node("api", { autoscale: { maxReplicas: 12 } }), node("db")] }),
    { op: "setAutoscale", nodeId: "api", autoscale: { maxReplicas: 40, targetUtilisation: 0.6 } },
  );

  itRoundTrips(
    "unsetAutoscale",
    design({ nodes: [node("api", { autoscale: { maxReplicas: 12 } }), node("db")] }),
    { op: "unsetAutoscale", nodeId: "api" },
  );

  // Clearing nothing, which a replayed log can reach and which must stay a
  // no-op rather than writing a key back.
  itRoundTrips("unsetAutoscale over a fixed fleet", design(), {
    op: "unsetAutoscale",
    nodeId: "api",
  });

  itRoundTrips("setRateLimit over no limit", design(), {
    op: "setRateLimit",
    nodeId: "api",
    rateLimitRps: 100,
  });

  itRoundTrips(
    "setRateLimit over a limit that was already there",
    design({ nodes: [node("api", { rateLimitRps: 100 }), node("db")] }),
    { op: "setRateLimit", nodeId: "api", rateLimitRps: { byRequestClass: { reads: 2000 } } },
  );

  itRoundTrips(
    "unsetRateLimit",
    design({ nodes: [node("api", { rateLimitRps: 100 }), node("db")] }),
    { op: "unsetRateLimit", nodeId: "api" },
  );

  itRoundTrips("unsetRateLimit over no limit", design(), { op: "unsetRateLimit", nodeId: "api" });

  itRoundTrips(
    "setRateLimit over a measured limit, which loses its source and gets it back",
    design({
      nodes: [
        node("api", { rateLimitRps: 100, provenance: { rateLimitRps: { source: "measured" } } }),
        node("db"),
      ],
    }),
    { op: "setRateLimit", nodeId: "api", rateLimitRps: 250 },
  );

  itRoundTrips(
    "setNodeLabel over a name that was already there",
    design({ nodes: [node("api", { label: "Web" }), node("db")] }),
    { op: "setNodeLabel", nodeId: "api", label: "Mobile" },
  );

  // The case `unsetNodeLabel` exists for: no label, so the inverse has to remove
  // the key rather than write the component's name into the document.
  itRoundTrips("setNodeLabel on a node that had none", design(), {
    op: "setNodeLabel",
    nodeId: "api",
    label: "Mobile",
  });

  itRoundTrips(
    "unsetNodeLabel on a node that has one",
    design({ nodes: [node("api", { label: "Web" }), node("db")] }),
    { op: "unsetNodeLabel", nodeId: "api" },
  );

  itRoundTrips("unsetNodeLabel on a node that has none", design(), {
    op: "unsetNodeLabel",
    nodeId: "api",
  });

  itRoundTrips(
    "setNodeNotes over notes that were already there",
    design({ nodes: [node("api", { notes: "From the load test" }), node("db")] }),
    { op: "setNodeNotes", nodeId: "api", notes: "From the dashboard, p99 over a week" },
  );

  itRoundTrips("setNodeNotes on a node that had none", design(), {
    op: "setNodeNotes",
    nodeId: "api",
    notes: "From the dashboard",
  });

  itRoundTrips(
    "unsetNodeNotes on a node that has some",
    design({ nodes: [node("api", { notes: "From the load test" }), node("db")] }),
    { op: "unsetNodeNotes", nodeId: "api" },
  );

  itRoundTrips("unsetNodeNotes on a node that has none", design(), {
    op: "unsetNodeNotes",
    nodeId: "api",
  });

  itRoundTrips(
    "setNodeOwners over owners that were already there",
    design({ nodes: [node("api", { owners: ["Checkout"] }), node("db")] }),
    { op: "setNodeOwners", nodeId: "api", owners: ["Payments", "Risk"] },
  );

  // No owners of its own, so the inverse has to remove the key rather than write an empty list.
  itRoundTrips("setNodeOwners on a node that had none", design(), {
    op: "setNodeOwners",
    nodeId: "api",
    owners: ["Payments"],
  });

  itRoundTrips(
    "unsetNodeOwners on a node that has some",
    design({ nodes: [node("api", { owners: ["Checkout"] }), node("db")] }),
    { op: "unsetNodeOwners", nodeId: "api" },
  );

  itRoundTrips("unsetNodeOwners on a node that has none", design(), {
    op: "unsetNodeOwners",
    nodeId: "api",
  });

  itRoundTrips("addEdge", design(), { op: "addEdge", edge: edge("db-api", "db", "api") });

  itRoundTrips("removeEdge", design(), { op: "removeEdge", edgeId: "api-db" });

  // The route comes back with the edge, in the same batch.
  itRoundTrips(
    "removeEdge with a route",
    design({
      routes: { "api-db": { from: { side: "right", slot: 0 }, waypoints: [{ x: 10, y: 20 }] } },
    }),
    { op: "removeEdge", edgeId: "api-db" },
  );

  itRoundTrips("patchEdge changing a field that was set", design(), {
    op: "patchEdge",
    edgeId: "api-db",
    patch: { mode: "async" },
  });

  // A patch that ADDS a field inverts to one that clears it — `clearedBy` reads
  // an `undefined` value as an explicit clear, so absence needs no special case.
  itRoundTrips("patchEdge adding a field the edge did not have", design(), {
    op: "patchEdge",
    edgeId: "api-db",
    patch: { timeoutMs: 250 },
  });

  itRoundTrips("setGroup creating a group that did not exist", design(), {
    op: "setGroup",
    group: group("tier", ["api", "db"]),
  });

  itRoundTrips("setGroup replacing one that did", design({ groups: [group("tier", ["api"])] }), {
    op: "setGroup",
    group: group("tier", ["api", "db"]),
  });

  itRoundTrips(
    "removeGroup with nothing referring to it",
    design({ groups: [group("tier", ["api", "db"])] }),
    { op: "removeGroup", groupId: "tier" },
  );

  /**
   * A group can be referenced two ways — held as a child, or named as a parent
   * — and `removeGroup` clears both. The inverse has to put the group back
   * BEFORE the references, since `setGroup` refuses to name one that is absent.
   */
  itRoundTrips(
    "removeGroup that a holder and a child both reference",
    design({
      groups: [
        group("inner", ["api"]),
        group("outer", ["inner", "db"]),
        group("nested", [], { parentId: "inner" }),
      ],
    }),
    { op: "removeGroup", groupId: "inner" },
  );

  itRoundTrips("move over an existing hint", design({ layout: { api: { x: 1, y: 2 } } }), {
    op: "move",
    nodeId: "api",
    to: { x: 30, y: 40 },
  });

  // Every node in an imported design is in this state: no hint at all, so the
  // inverse has to erase the key rather than pin the node where it landed.
  itRoundTrips("move on a node that had no hint", design(), {
    op: "move",
    nodeId: "api",
    to: { x: 30, y: 40 },
  });

  itRoundTrips("move on the only positioned node, so `layout` itself goes", design(), {
    op: "move",
    nodeId: "api",
    to: { x: 30, y: 40 },
  });

  itRoundTrips("unsetLayout", design({ layout: { api: { x: 1, y: 2 } } }), {
    op: "unsetLayout",
    nodeId: "api",
  });

  itRoundTrips("unsetLayout on a node that had no hint", design(), {
    op: "unsetLayout",
    nodeId: "api",
  });

  itRoundTrips("setEdgeRoute", design(), {
    op: "setEdgeRoute",
    edgeId: "api-db",
    route: { from: { side: "bottom" }, to: { side: "top" } },
  });

  // Over a route that already existed, so the inverse restores rather than erases.
  itRoundTrips(
    "setEdgeRoute over an existing one",
    design({ routes: { "api-db": { waypoints: [{ x: 8, y: 8 }] } } }),
    {
      op: "setEdgeRoute",
      edgeId: "api-db",
      route: { to: { side: "left" } },
    },
  );

  itRoundTrips("unsetEdgeRoute", design({ routes: { "api-db": { from: { side: "right" } } } }), {
    op: "unsetEdgeRoute",
    edgeId: "api-db",
  });

  itRoundTrips("unsetEdgeRoute on an edge the generator owned", design(), {
    op: "unsetEdgeRoute",
    edgeId: "api-db",
  });

  it.each([
    [{ label: "" }, { op: "setNodeLabel", nodeId: "api", label: "Orders" }],
    [{ label: " " }, { op: "unsetNodeLabel", nodeId: "api" }],
    [{ notes: "" }, { op: "setNodeNotes", nodeId: "api", notes: "The front door" }],
    [{ notes: "" }, { op: "unsetNodeNotes", nodeId: "api" }],
    [{ owners: [] }, { op: "setNodeOwners", nodeId: "api", owners: ["Payments"] }],
    [{ owners: [""] }, { op: "unsetNodeOwners", nodeId: "api" }],
  ] satisfies [Partial<NodeInstance>, Command][])(
    "clears a field that the file held empty, %o",
    (empty, command) => {
      const start = design();
      const nodes = start.nodes.map((each) => (each.id === "api" ? { ...each, ...empty } : each));
      const forward = applyCommand({ ...start, nodes }, command);

      const [field = ""] = Object.keys(empty);
      const undone = applyCommand(forward.design, forward.inverse).design;
      expect(undone.nodes.find(({ id }) => id === "api")).not.toHaveProperty(field);
    },
  );

  // Its own inverse, which is what makes applying it twice a no-op.
  itRoundTrips("reverseEdge", design(), { op: "reverseEdge", edgeId: "api-db" });

  const withPorts = (from: string | undefined, to: string | undefined): Design => {
    const start = design();
    const edges = start.edges.map((each) =>
      each.id === "api-db"
        ? {
            ...each,
            from: { ...each.from, ...(from !== undefined && { port: from }) },
            to: { ...each.to, ...(to !== undefined && { port: to }) },
          }
        : each,
    );
    return { ...start, edges };
  };
  // The swap drops the names of the ports, so the inverse has to bring them back.
  itRoundTrips("reverseEdge with two ports", withPorts("requests", "queries"), {
    op: "reverseEdge",
    edgeId: "api-db",
  });
  itRoundTrips("reverseEdge with a port at one end", withPorts(undefined, "queries"), {
    op: "reverseEdge",
    edgeId: "api-db",
  });

  // The route swaps ends with the edge, and swapping twice is the identity too.
  itRoundTrips(
    "reverseEdge with a route",
    design({
      routes: {
        "api-db": {
          from: { side: "right", slot: 0 },
          to: { side: "left" },
          waypoints: [
            { x: 10, y: 20 },
            { x: 30, y: 40 },
          ],
        },
      },
    }),
    { op: "reverseEdge", edgeId: "api-db" },
  );
});

/**
 * Reversal order is the thing a batch gets wrong quietly. Undoing
 * `add node, add edge` has to drop the edge first — the other order asks
 * `removeNode` to delete a node an edge still points at, which cascades that
 * edge away and leaves a design that merely resembles the original.
 */
describe("a batch inverts in reverse order", () => {
  itRoundTrips("three non-commuting members", design(), {
    op: "batch",
    label: "added a cache in front of the store",
    commands: [
      { op: "addNode", node: node("cache"), layout: { x: 7, y: 7 } },
      { op: "addEdge", edge: edge("api-cache", "api", "cache") },
      { op: "setParam", nodeId: "cache", key: "concurrency", value: 512 },
    ],
  });

  it("drops the edge before the node it hangs off", () => {
    const start = design();
    const forward = applyCommand(start, {
      op: "batch",
      label: "added a cache",
      commands: [
        { op: "addNode", node: node("cache") },
        { op: "addEdge", edge: edge("api-cache", "api", "cache") },
      ],
    });

    expect(forward.inverse).toStrictEqual({
      op: "batch",
      label: "added a cache",
      commands: [
        { op: "removeEdge", edgeId: "api-cache" },
        { op: "removeNode", nodeId: "cache" },
      ],
    });
  });

  itRoundTrips("a nested batch", design(), {
    op: "batch",
    label: "outer",
    commands: [
      { op: "addNode", node: node("cache") },
      {
        op: "batch",
        label: "inner",
        commands: [
          { op: "setReplicas", nodeId: "api", replicas: 4 },
          { op: "addEdge", edge: edge("api-cache", "api", "cache") },
        ],
      },
    ],
  });
});

/**
 * What makes "proven per command" a rule rather than a habit.
 *
 * Two gates, and a fourteenth command has to pass both. The compiler is the
 * first: `Record<Command["op"], true>` cannot be built without a key per arm,
 * so adding an op to the union breaks this file until it is named here. The
 * second is below — naming it is not enough, it has to have been round-tripped.
 *
 * Written out rather than read off the Zod schema, which would need a cast
 * through `z.lazy`'s internals to reach the union's options. This says the same
 * thing to the same standard, in the type system rather than at runtime.
 *
 * Safe to run last despite `roundTripped` being filled during collection: every
 * `describe` body has already run by the time any `it` body does.
 */
describe("coverage", () => {
  it("has a case for every command in the union", () => {
    const everyOp: Record<Command["op"], true> = {
      addNode: true,
      removeNode: true,
      setComponent: true,
      setParam: true,
      unsetParam: true,
      setReplicas: true,
      setProvenance: true,
      unsetProvenance: true,
      setAutoscale: true,
      unsetAutoscale: true,
      setRateLimit: true,
      unsetRateLimit: true,
      setObserved: true,
      setNodeLabel: true,
      unsetNodeLabel: true,
      setNodeNotes: true,
      unsetNodeNotes: true,
      setNodeOwners: true,
      unsetNodeOwners: true,
      addEdge: true,
      removeEdge: true,
      patchEdge: true,
      setGroup: true,
      removeGroup: true,
      move: true,
      unsetLayout: true,
      setEdgeRoute: true,
      unsetEdgeRoute: true,
      reverseEdge: true,
      setTitle: true,
      setDescription: true,
      setIgnore: true,
      batch: true,
    };

    const missing = Object.keys(everyOp).filter((op) => !roundTripped.has(op as Command["op"]));

    expect(missing).toEqual([]);
  });
});
