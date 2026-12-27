import { toCanonicalDesignForm } from "kzkt/design/canonical-form";
import { applyCommand } from "kzkt/design/commands";
import { diffDesigns, isEmptyDiff } from "kzkt/design/diff";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const CHAIN: Design = {
  title: "Chain",
  nodes: [
    // A stated label, for `unsetNodeLabel`'s sake and for the same reason the
    // param below is stated: a clear with nothing to clear is a no-op, and a
    // no-op passes this guard while proving nothing.
    { id: "client", componentId: "client", replicas: 1, label: "Web", notes: "The web app" },
    // A stated param, so `unsetParam` has something to clear as a standalone
    // command below — the same reason the group beneath exists. `db` is left
    // bare on purpose: the sparse-param test above reads its `from` as
    // `undefined`.
    // A stated `autoscale`, for `unsetAutoscale`'s sake and for the reason the
    // label above is stated.
    {
      id: "api",
      componentId: "app-server",
      replicas: 6,
      params: { replicaCapacityRps: 400 },
      // A stated rate limit, so `unsetRateLimit` has one to clear.
      rateLimitRps: 3000,
      autoscale: { maxReplicas: 24 },
      // Stated owners, so `unsetNodeOwners` has some to clear.
      owners: ["Checkout"],
      // A stated entry, so `unsetProvenance` has one to remove.
      provenance: { replicaCapacityRps: { source: "measured" } },
    },
    { id: "db", componentId: "nosql-store", replicas: 1 },
  ],
  edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
  // A pre-existing group, so `removeGroup` has something to remove as a
  // standalone command in `EVERY_COMMAND` below — every other row there
  // starts from CHAIN as given, and this one is no exception.
  groups: [{ id: "existing", label: "Existing", tags: [], childIds: ["db"] }],
};

const after = (...commands: Command[]): Design =>
  commands.reduce((design, command) => applyCommand(design, command).design, CHAIN);

describe("diffDesigns", () => {
  it("says nothing about a design compared with itself", () => {
    expect(isEmptyDiff(diffDesigns(CHAIN, CHAIN))).toBe(true);
  });

  it("says nothing about owners that are equal but were read twice", () => {
    expect(diffDesigns(CHAIN, structuredClone(CHAIN)).ownersChanged).toEqual([]);
  });

  it("reports a node added and a node removed, not one of each as a change", () => {
    const grown = after({
      op: "addNode",
      node: { id: "cache", componentId: "cache", replicas: 1 },
    });

    expect(diffDesigns(CHAIN, grown).nodesAdded).toEqual(["cache"]);
    expect(diffDesigns(grown, CHAIN).nodesRemoved).toEqual(["cache"]);
  });

  it("reports a replica count moving, with both sides", () => {
    const scaled = after({ op: "setReplicas", nodeId: "db", replicas: 4 });

    expect(diffDesigns(CHAIN, scaled).replicasChanged).toEqual([
      { nodeId: "db", before: 1, after: 4 },
    ]);
  });

  it("reports a param set, and a param cleared back to its default", () => {
    // Params are sparse, so absence IS a value — the registry's default in
    // force. Reading only the later side's keys would report the first of these
    // and stay silent on the second.
    const skewed = after({ op: "setParam", nodeId: "db", key: "keySkew", value: 0.6 });

    expect(diffDesigns(CHAIN, skewed).paramsChanged).toEqual([
      { nodeId: "db", key: "keySkew", before: undefined, after: 0.6 },
    ]);
    expect(diffDesigns(skewed, CHAIN).paramsChanged).toEqual([
      { nodeId: "db", key: "keySkew", before: 0.6, after: undefined },
    ]);
  });

  it("reports the observed figures of a node that changed, with both sides", () => {
    const changed = after({
      op: "setObserved",
      nodeId: "db",
      observed: { rps: 900, latencyP50Ms: 4 },
    });
    const cleared = applyCommand(changed, { op: "setObserved", nodeId: "db", observed: {} }).design;

    expect(diffDesigns(CHAIN, changed).observedChanged).toEqual([
      { nodeId: "db", before: undefined, after: { rps: 900, latencyP50Ms: 4 } },
    ]);
    expect(diffDesigns(changed, cleared).observedChanged).toEqual([
      { nodeId: "db", before: { rps: 900, latencyP50Ms: 4 }, after: undefined },
    ]);
    expect(diffDesigns(changed, changed).observedChanged).toEqual([]);
  });

  it("reports a change in any observed figure, including the interval of the median and the request count", () => {
    const measured = {
      rps: 900,
      latencyP50Ms: 4,
      latencyP50LowMs: 3,
      latencyP50HighMs: 5,
      latencyP99Ms: 40,
      requestCount: 500,
    };
    const withMeasured = after({ op: "setObserved", nodeId: "db", observed: measured });

    for (const [field, changedValue] of [
      ["latencyP50LowMs", 2],
      ["latencyP50HighMs", 6],
      ["requestCount", 800],
    ] as const) {
      const withChange = applyCommand(withMeasured, {
        op: "setObserved",
        nodeId: "db",
        observed: { ...measured, [field]: changedValue },
      }).design;

      expect(
        diffDesigns(withMeasured, withChange).observedChanged,
        `${field} changed and the diff did not say so`,
      ).toHaveLength(1);
    }
  });

  it("reports a node that became a different component, with both sides", () => {
    const changed = after({ op: "setComponent", nodeId: "db", component: "sql-store" });

    expect(diffDesigns(CHAIN, changed).componentsChanged).toEqual([
      { nodeId: "db", before: "nosql-store", after: "sql-store" },
    ]);
    expect(diffDesigns(CHAIN, changed).nodesAdded).toEqual([]);
  });

  it("reports the source of a field, when a command writes one and when an edit removes one", () => {
    const marked = after({
      op: "setProvenance",
      nodeId: "db",
      field: "replicas",
      source: "assumed",
    });
    const typed = after({ op: "setParam", nodeId: "api", key: "replicaCapacityRps", value: 900 });

    expect(diffDesigns(CHAIN, marked).provenanceChanged).toEqual([
      { nodeId: "db", field: "replicas", before: undefined, after: "assumed" },
    ]);
    expect(diffDesigns(CHAIN, typed).provenanceChanged).toEqual([
      { nodeId: "api", field: "replicaCapacityRps", before: "measured", after: undefined },
    ]);
  });

  it("describes a changed edge as a patch that would replay the change", () => {
    const retried = after({
      op: "patchEdge",
      edgeId: "api-db",
      patch: { timeoutMs: 50, retry: { attempts: 3 } },
    });
    const [change] = diffDesigns(CHAIN, retried).edgesChanged;

    expect(change?.edgeId).toBe("api-db");
    expect(change?.patch).toEqual({ timeoutMs: 50, retry: { attempts: 3 } });
  });

  it("carries a cleared edge field as an explicit undefined", () => {
    // `commands.ts` reads a key present with `undefined` as "clear this" and an
    // absent key as "leave it alone". A patch that dropped the cleared keys
    // would describe an edit that cannot be replayed — removing a timeout would
    // read as changing nothing at all.
    const withTimeout = after({ op: "patchEdge", edgeId: "api-db", patch: { timeoutMs: 50 } });
    const [change] = diffDesigns(withTimeout, CHAIN).edgesChanged;

    expect(change?.patch).toHaveProperty("timeoutMs");
    expect(change?.patch.timeoutMs).toBeUndefined();
  });

  it("ignores a node that only moved", () => {
    // Invariant 11: layout is not the design. `toCanonicalDesignForm` drops it and
    // so does this, or every drag would show up as an edit.
    const nudged = after({ op: "move", nodeId: "api", to: { x: 400, y: 120 } });

    expect(toCanonicalDesignForm(nudged)).toBe(toCanonicalDesignForm(CHAIN));
    expect(isEmptyDiff(diffDesigns(CHAIN, nudged))).toBe(true);
  });

  it("reports a group, which no UI can create and the reducer can", () => {
    const grouped = after({
      op: "setGroup",
      group: { id: "zone", label: "Trust zone", tags: ["trust-zone"], childIds: ["db"] },
    });

    expect(diffDesigns(CHAIN, grouped).groupsAdded).toEqual(["zone"]);
    expect(
      diffDesigns(
        grouped,
        after(
          {
            op: "setGroup",
            group: { id: "zone", label: "Trust zone", tags: ["trust-zone"], childIds: ["db"] },
          },
          {
            op: "setGroup",
            group: {
              id: "zone",
              label: "Trust zone",
              tags: ["trust-zone"],
              childIds: ["db", "api"],
            },
          },
        ),
      ).groupsChanged,
    ).toEqual(["zone"]);
  });
});

/**
 * The property the field-by-field cases cannot give on their own.
 *
 * `toCanonicalDesignForm` is what the storage layer calls "a different design", so
 * a diff reporting nothing about two designs that hash differently is a diff
 * that contradicts the thing deciding identity. This is also what caught the
 * missing group coverage — `setGroup` is a working command with no UI,
 * so nobody would have remembered it.
 */
describe("completeness against the canonical form", () => {
  /**
   * The arms a diff is not expected to see. `move`, `unsetLayout`,
   * `setEdgeRoute` and `unsetEdgeRoute` are all sidecar — `layout` and `routes`,
   * both of which the canonical form drops; `batch` only wraps arms already
   * here. Both sets below are keyed by one of these, so neither can drift.
   *
   * `reverseEdge` is deliberately NOT here: swapping an edge's ends changes
   * where the traffic goes, so it is semantic and a diff must report it.
   */
  type LayoutOnlyOp = "move" | "unsetLayout" | "setEdgeRoute" | "unsetEdgeRoute";

  type DiffableOp = Exclude<Command["op"], LayoutOnlyOp | "batch">;

  /**
   * Every command arm that moves the canonical form, KEYED BY ITS OP.
   *
   * A record rather than an array with a hand-written list of what the array
   * should hold. That list was this file's own bug: it named eleven arms against
   * a union of fourteen, and `setTitle`, `unsetParam` and `unsetLayout` were each
   * added without it noticing — exactly the failure its comment described. One of
   * them mattered: `diffDesigns` was blind to `setTitle`, so renaming a design
   * reported no change at all and the panel said "this is the same design".
   *
   * A record cannot drift. A new arm is a missing key, and a missing key does not
   * compile.
   */
  const EVERY_COMMAND: Record<DiffableOp, Command> = {
    addNode: {
      op: "addNode",
      node: { id: "cache", componentId: "cache", replicas: 1 },
    },
    removeNode: { op: "removeNode", nodeId: "db" },
    setComponent: { op: "setComponent", nodeId: "db", component: "sql-store" },
    setParam: { op: "setParam", nodeId: "db", key: "keySkew", value: 0.6 },
    unsetParam: { op: "unsetParam", nodeId: "api", key: "replicaCapacityRps" },
    setReplicas: { op: "setReplicas", nodeId: "db", replicas: 9 },
    setProvenance: { op: "setProvenance", nodeId: "db", field: "replicas", source: "assumed" },
    unsetProvenance: { op: "unsetProvenance", nodeId: "api", field: "replicaCapacityRps" },
    setAutoscale: { op: "setAutoscale", nodeId: "db", autoscale: { maxReplicas: 12 } },
    unsetAutoscale: { op: "unsetAutoscale", nodeId: "api" },
    setRateLimit: {
      op: "setRateLimit",
      nodeId: "db",
      rateLimitRps: { byRequestClass: { reads: 100 }, default: 50 },
    },
    unsetRateLimit: { op: "unsetRateLimit", nodeId: "api" },
    setObserved: { op: "setObserved", nodeId: "db", observed: { rps: 900, latencyP50Ms: 4 } },
    setNodeLabel: { op: "setNodeLabel", nodeId: "db", label: "Order records" },
    unsetNodeLabel: { op: "unsetNodeLabel", nodeId: "client" },
    setNodeNotes: { op: "setNodeNotes", nodeId: "db", notes: "Rates from the dashboard" },
    unsetNodeNotes: { op: "unsetNodeNotes", nodeId: "client" },
    setNodeOwners: { op: "setNodeOwners", nodeId: "db", owners: ["Payments"] },
    unsetNodeOwners: { op: "unsetNodeOwners", nodeId: "api" },
    addEdge: { op: "addEdge", edge: edge("client-db", "client", "db") },
    removeEdge: { op: "removeEdge", edgeId: "api-db" },
    patchEdge: { op: "patchEdge", edgeId: "api-db", patch: { mode: "async" } },
    reverseEdge: { op: "reverseEdge", edgeId: "api-db" },
    setGroup: {
      op: "setGroup",
      group: { id: "zone", label: "Zone", tags: ["deployment"], childIds: ["api"] },
    },
    removeGroup: { op: "removeGroup", groupId: "existing" },
    setTitle: { op: "setTitle", title: "Renamed" },
    setDescription: { op: "setDescription", description: "What this is for." },
    setIgnore: { op: "setIgnore", rule: "cache.is-the-store", isIgnored: true },
  };

  it.each(Object.entries(EVERY_COMMAND))(
    "reports something after %s, which moves the canonical form",
    (label, command) => {
      const changed = after(command);

      // The premise. If a command does not move the canonical form it belongs in
      // `LAYOUT_ONLY`, not here.
      expect(toCanonicalDesignForm(changed), label).not.toBe(toCanonicalDesignForm(CHAIN));
      expect(isEmptyDiff(diffDesigns(CHAIN, changed)), label).toBe(false);
    },
  );

  it("excludes only the arms that cannot move the canonical form", () => {
    // The other half of the guard, and the half that was missing. Membership of
    // `EVERY_COMMAND` is now checked by the compiler; what the compiler cannot
    // check is whether an EXCLUSION deserves to be one. A layout command that
    // started moving the canonical form would otherwise sit silently outside a
    // record that looks exhaustive.
    const layoutOnly: Record<LayoutOnlyOp, Command> = {
      move: { op: "move", nodeId: "db", to: { x: 99, y: 99 } },
      unsetLayout: { op: "unsetLayout", nodeId: "db" },
      setEdgeRoute: { op: "setEdgeRoute", edgeId: "api-db", route: { from: { side: "bottom" } } },
      unsetEdgeRoute: { op: "unsetEdgeRoute", edgeId: "api-db" },
    };

    Object.values(layoutOnly).forEach((command) => {
      expect(toCanonicalDesignForm(after(command)), command.op).toBe(toCanonicalDesignForm(CHAIN));
    });
  });
});
