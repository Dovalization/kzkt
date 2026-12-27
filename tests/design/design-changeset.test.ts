import { toCanonicalDesignForm } from "kzkt/design/canonical-form";
import { isDisjoint, toChangeset } from "kzkt/design/changeset";
import { applyCommand } from "kzkt/design/commands";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * A changeset is a diff read as edits, which only became possible when a merge
 * base did. Phase 39
 *
 * The property below is the acceptance criterion the scope names, and it leans
 * on one `diffDesigns` already carries: the diff is complete with respect to
 * `toCanonicalDesignForm`. So a changeset derived from it must be able to
 * RECONSTRUCT the far side, not merely describe it — and if that fails, the
 * diff is incomplete somewhere and this says where.
 */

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
    // Labelled, so `unsetNodeLabel` has a name to clear. Clearing one that was
    // never there is a no-op, and a no-op replays onto the base perfectly while
    // proving nothing about the arm.
    { id: "client", componentId: "client", replicas: 1, label: "Web", notes: "The web app" },
    {
      id: "api",
      componentId: "app-server",
      replicas: 6,
      params: { replicaCapacityRps: 400 },
      // A stated rate limit, so `unsetRateLimit` has one to clear.
      rateLimitRps: 3000,
      // Stated owners, so `unsetNodeOwners` has some to clear.
      owners: ["Checkout"],
      // A stated entry, so `unsetProvenance` has one to remove.
      provenance: { replicaCapacityRps: { source: "measured" } },
    },
    // An autoscaler, so `unsetAutoscale` has one to remove.
    { id: "db", componentId: "nosql-store", replicas: 1, autoscale: { maxReplicas: 4 } },
  ],
  edges: [
    edge("client-api", "client", "api"),
    edge("api-db", "api", "db", { fanout: 3, provenance: { mode: { source: "assumed" } } }),
  ],
  groups: [{ id: "existing", label: "Existing", tags: [], childIds: ["db"] }],
};

const after = (...commands: Command[]): Design =>
  commands.reduce((design, command) => applyCommand(design, command).design, CHAIN);

/** Every command in the changeset, applied to `base`, in the order given. */
const replayOnto = (base: Design, target: Design): Design =>
  toChangeset(base, target).reduce(
    (design, edit) => applyCommand(design, edit.command).design,
    base,
  );

describe("toChangeset reconstructs the far side", () => {
  /**
   * The arms that move the canonical form, keyed by op so the record cannot
   * drift — the same guard `design-diff.test.ts` uses, and for the reason that
   * file learned the hard way: a hand-written list silently missed three arms.
   */
  type LayoutOnlyOp = "move" | "unsetLayout" | "setEdgeRoute" | "unsetEdgeRoute";
  type DiffableOp = Exclude<Command["op"], LayoutOnlyOp | "batch">;

  const EVERY_COMMAND: Record<DiffableOp, Command> = {
    addNode: { op: "addNode", node: { id: "cache", componentId: "cache", replicas: 1 } },
    removeNode: { op: "removeNode", nodeId: "db" },
    setComponent: { op: "setComponent", nodeId: "db", component: "sql-store" },
    setParam: { op: "setParam", nodeId: "db", key: "keySkew", value: 0.6 },
    unsetParam: { op: "unsetParam", nodeId: "api", key: "replicaCapacityRps" },
    setReplicas: { op: "setReplicas", nodeId: "db", replicas: 9 },
    setProvenance: { op: "setProvenance", nodeId: "db", field: "replicas", source: "assumed" },
    unsetProvenance: { op: "unsetProvenance", nodeId: "api", field: "replicaCapacityRps" },
    setAutoscale: { op: "setAutoscale", nodeId: "db", autoscale: { maxReplicas: 12 } },
    unsetAutoscale: { op: "unsetAutoscale", nodeId: "db" },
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
    setDescription: { op: "setDescription", description: "What for." },
    setIgnore: { op: "setIgnore", rule: "cache.is-the-store", isIgnored: true },
  };

  it.each(Object.entries(EVERY_COMMAND))("replays %s back onto the base", (op, command) => {
    const target = after(command);

    expect(toCanonicalDesignForm(replayOnto(CHAIN, target)), op).toBe(
      toCanonicalDesignForm(target),
    );
  });

  it("says nothing about a design compared with itself", () => {
    expect(toChangeset(CHAIN, CHAIN)).toEqual([]);
  });

  /**
   * The ordering constraint, as a case rather than as a comment. `removeNode`
   * cascades, so a node removed before the explicit `removeEdge` leaves that
   * command with nothing to remove — and a dropped command in a merge is work
   * silently lost.
   */
  it("removes an edge before the node whose removal would have taken it", () => {
    const target = after(
      { op: "removeEdge", edgeId: "api-db" },
      { op: "removeNode", nodeId: "db" },
    );

    expect(toChangeset(CHAIN, target).map((edit) => edit.command.op)).toEqual([
      "removeEdge",
      "removeNode",
      "setGroup",
    ]);
    expect(toCanonicalDesignForm(replayOnto(CHAIN, target))).toBe(toCanonicalDesignForm(target));
  });

  it.each([
    ["a store that is there", "client", []],
    [
      "a store that is new",
      "cache",
      [{ op: "addNode", node: { id: "cache", componentId: "cache", replicas: 1 } }],
    ],
  ] satisfies [string, string, Command[]][])(
    "keeps an edge that moved off a removed node to %s",
    (_name, nodeId, added) => {
      const target = after(
        ...added,
        { op: "patchEdge", edgeId: "api-db", patch: { to: { nodeId } } },
        { op: "removeNode", nodeId: "db" },
      );

      expect(target.edges.map(({ id }) => id)).toContain("api-db");
      const patches = toChangeset(CHAIN, target).filter(
        ({ command }) => command.op === "patchEdge",
      );
      expect(patches).toHaveLength(1);
      expect(toCanonicalDesignForm(replayOnto(CHAIN, target))).toBe(toCanonicalDesignForm(target));
    },
  );

  it("adds a node before the edge that names it", () => {
    const target = after(
      { op: "addNode", node: { id: "cache", componentId: "cache", replicas: 1 } },
      { op: "addEdge", edge: edge("api-cache", "api", "cache") },
    );

    expect(toCanonicalDesignForm(replayOnto(CHAIN, target))).toBe(toCanonicalDesignForm(target));
  });

  it("carries several unrelated edits at once", () => {
    const target = after(
      { op: "setTitle", title: "Widened" },
      { op: "setReplicas", nodeId: "db", replicas: 4 },
      { op: "setParam", nodeId: "api", key: "replicaCapacityRps", value: 900 },
      { op: "addNode", node: { id: "cache", componentId: "cache", replicas: 2 } },
      { op: "addEdge", edge: edge("api-cache", "api", "cache") },
      { op: "patchEdge", edgeId: "api-db", patch: { timeoutMs: 250 } },
    );

    expect(toCanonicalDesignForm(replayOnto(CHAIN, target))).toBe(toCanonicalDesignForm(target));
  });

  it("replays a typed figure with no entry, and says so once", () => {
    const target = after({ op: "setParam", nodeId: "api", key: "replicaCapacityRps", value: 900 });

    expect(toChangeset(CHAIN, target).map((edit) => edit.command.op)).toEqual(["setParam"]);
    expect(toCanonicalDesignForm(replayOnto(CHAIN, target))).toBe(toCanonicalDesignForm(target));
  });

  it("writes the source after the value, when one side changed both", () => {
    const target = after(
      { op: "setParam", nodeId: "api", key: "replicaCapacityRps", value: 900 },
      { op: "setProvenance", nodeId: "api", field: "replicaCapacityRps", source: "derived" },
    );

    expect(toChangeset(CHAIN, target).map((edit) => edit.command.op)).toEqual([
      "setParam",
      "setProvenance",
    ]);
    expect(toCanonicalDesignForm(replayOnto(CHAIN, target))).toBe(toCanonicalDesignForm(target));
  });

  it("replays an edge edit that removed the entry of its field", () => {
    const target = after({ op: "patchEdge", edgeId: "api-db", patch: { mode: "async" } });

    expect(toCanonicalDesignForm(replayOnto(CHAIN, target))).toBe(toCanonicalDesignForm(target));
  });

  /** Clearing a param is not the same edit as setting one — invariant 3. */
  it("clears a param rather than writing its default back", () => {
    const target = after({ op: "unsetParam", nodeId: "api", key: "replicaCapacityRps" });

    expect(toChangeset(CHAIN, target).map((edit) => edit.command)).toEqual([
      { op: "unsetParam", nodeId: "api", key: "replicaCapacityRps" },
    ]);
  });

  /**
   * `index` is deliberately absent: array position is not semantic, and a
   * position taken from one document means nothing in the one this replays onto.
   */
  it("never carries an array position", () => {
    const target = after({
      op: "addNode",
      node: { id: "cache", componentId: "cache", replicas: 1 },
      index: 0,
    });

    expect(toChangeset(CHAIN, target)[0]?.command).toEqual({
      op: "addNode",
      node: { id: "cache", componentId: "cache", replicas: 1 },
    });
  });

  /**
   * The namer is supplied because the good answer needs the registry, and the
   * consequence of not having one is visible: a replayed edit's label reaches
   * the commit-message draft, where a raw uuid names nothing on the board.
   */
  it("names a node through the caller's registry when one is given", () => {
    const target = after({ op: "setReplicas", nodeId: "db", replicas: 4 });
    const named = toChangeset(CHAIN, target, (nodeId) =>
      nodeId === "db" ? "Orders store" : nodeId,
    );

    expect(named[0]?.label).toBe("Orders store ×1 → ×4");
  });

  it("labels an edit by the node's own name, not its id", () => {
    const named: Design = {
      ...CHAIN,
      nodes: CHAIN.nodes.map((node) =>
        node.id === "db" ? { ...node, label: "Orders store" } : node,
      ),
    };
    const target = {
      ...named,
      nodes: named.nodes.map((n) => (n.id === "db" ? { ...n, replicas: 4 } : n)),
    };

    expect(toChangeset(named, target)[0]?.label).toBe("Orders store ×1 → ×4");
  });
});

describe("isDisjoint", () => {
  it("is true when the two sides touched different nodes", () => {
    const mine = after({ op: "setReplicas", nodeId: "db", replicas: 4 });
    const theirs = after({ op: "setReplicas", nodeId: "api", replicas: 9 });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(true);
  });

  it("is true when each side added a node of its own", () => {
    const mine = after({
      op: "addNode",
      node: { id: "cache", componentId: "cache", replicas: 1 },
    });
    const theirs = after({
      op: "addNode",
      node: { id: "queue", componentId: "queue", replicas: 1 },
    });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(true);
  });

  it("is false when both moved the same node's replicas", () => {
    const mine = after({ op: "setReplicas", nodeId: "db", replicas: 4 });
    const theirs = after({ op: "setReplicas", nodeId: "db", replicas: 9 });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(false);
  });

  /**
   * The granularity that makes the claim worth making. Two people setting
   * DIFFERENT params on one node have not collided, and saying they have would
   * turn a useful answer into "you both edited the database".
   */
  it("is true when two params on one node moved independently", () => {
    const mine = after({ op: "setParam", nodeId: "api", key: "replicaCapacityRps", value: 900 });
    const theirs = after({ op: "setParam", nodeId: "api", key: "queueLimit", value: 64 });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(true);
  });

  it("is false when one side said what a figure rests on and the other changed it", () => {
    const mine = after({ op: "setProvenance", nodeId: "db", field: "keySkew", source: "measured" });
    const theirs = after({ op: "setParam", nodeId: "db", key: "keySkew", value: 0.6 });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(false);
  });

  it("is false when one side marked the replica count and the other changed it", () => {
    const mine = after({
      op: "setProvenance",
      nodeId: "db",
      field: "replicas",
      source: "measured",
    });
    const theirs = after({ op: "setReplicas", nodeId: "db", replicas: 4 });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(false);
  });

  it("is false when both sides changed the observed figures of one node", () => {
    const mine = after({ op: "setObserved", nodeId: "db", observed: { rps: 900 } });
    const theirs = after({ op: "setObserved", nodeId: "db", observed: { latencyP50Ms: 4 } });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(false);
  });

  it("is true when one side changed the observed figures and the other a setting", () => {
    const mine = after({ op: "setObserved", nodeId: "db", observed: { rps: 900 } });
    const theirs = after({ op: "setReplicas", nodeId: "db", replicas: 4 });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(true);
  });

  it("is false when one side changed the component and the other its source", () => {
    const mine = after({ op: "setComponent", nodeId: "db", component: "sql-store" });
    const theirs = after({
      op: "setProvenance",
      nodeId: "db",
      field: "componentId",
      source: "assumed",
    });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(false);
  });

  it("is false when the same param moved on both sides", () => {
    const mine = after({ op: "setParam", nodeId: "api", key: "replicaCapacityRps", value: 900 });
    const theirs = after({ op: "setParam", nodeId: "api", key: "replicaCapacityRps", value: 100 });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(false);
  });

  /**
   * The case a key comparison cannot see, and the reason this takes designs.
   * `removeNode` cascades, so my removal reaches an edge THEY added while the
   * two changesets name different elements throughout.
   */
  it("is false when one side removed a node the other side connected to", () => {
    const mine = after({ op: "removeNode", nodeId: "db" });
    const theirs = after({ op: "addEdge", edge: edge("client-db", "client", "db") });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(false);
  });

  it("is false when one side removed a node the other side grouped", () => {
    const mine = after({ op: "removeNode", nodeId: "api" });
    const theirs = after({
      op: "setGroup",
      group: { id: "zone", label: "Zone", tags: [], childIds: ["api"] },
    });

    expect(isDisjoint(CHAIN, mine, theirs)).toBe(false);
  });

  it("is false when both renamed the document", () => {
    expect(
      isDisjoint(
        CHAIN,
        after({ op: "setTitle", title: "Mine" }),
        after({ op: "setTitle", title: "Theirs" }),
      ),
    ).toBe(false);
  });
});
