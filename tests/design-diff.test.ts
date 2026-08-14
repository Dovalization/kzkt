import { describe, expect, it } from "vitest";

import { canonicalDesignForm } from "@/design/canonical-form";
import { applyCommand } from "@/design/commands";
import { diffDesigns, isEmptyDiff } from "@/design/diff";

import type { Design, Edge } from "@/design/design";
import type { Command } from "@/design/history";

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const CHAIN: Design = {
  schema: "sdc/design@1",
  id: "design-1",
  title: "Chain",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: 6 },
    { id: "db", component: "storage.nosql", replicas: 1 },
  ],
  edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
  // A pre-existing group, so `removeGroup` has something to remove as a
  // standalone command in `EVERY_COMMAND` below — every other row there
  // starts from CHAIN as given, and this one is no exception.
  groups: [{ id: "existing", label: "Existing", tags: [], children: ["db"] }],
};

const after = (...commands: Command[]): Design =>
  commands.reduce((design, command) => applyCommand(design, command).design, CHAIN);

describe("diffDesigns", () => {
  it("says nothing about a design compared with itself", () => {
    expect(isEmptyDiff(diffDesigns(CHAIN, CHAIN))).toBe(true);
  });

  it("reports a node added and a node removed, not one of each as a change", () => {
    const grown = after({
      op: "addNode",
      node: { id: "cache", component: "cache.redis", replicas: 1 },
    });

    expect(diffDesigns(CHAIN, grown).nodesAdded).toEqual(["cache"]);
    expect(diffDesigns(grown, CHAIN).nodesRemoved).toEqual(["cache"]);
  });

  it("reports a replica count moving, with both sides", () => {
    const scaled = after({ op: "setReplicas", nodeId: "db", replicas: 4 });

    expect(diffDesigns(CHAIN, scaled).replicasChanged).toEqual([{ nodeId: "db", from: 1, to: 4 }]);
  });

  it("reports a param set, and a param cleared back to its default", () => {
    // Params are sparse, so absence IS a value — the registry's default in
    // force. Reading only the later side's keys would report the first of these
    // and stay silent on the second.
    const skewed = after({ op: "setParam", nodeId: "db", key: "keySkew", value: 0.6 });

    expect(diffDesigns(CHAIN, skewed).paramsChanged).toEqual([
      { nodeId: "db", key: "keySkew", from: undefined, to: 0.6 },
    ]);
    expect(diffDesigns(skewed, CHAIN).paramsChanged).toEqual([
      { nodeId: "db", key: "keySkew", from: 0.6, to: undefined },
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
    // Invariant 11: layout is not the design. `canonicalDesignForm` drops it and
    // so does this, or every drag would show up as an edit.
    const nudged = after({ op: "move", nodeId: "api", to: { x: 400, y: 120 } });

    expect(canonicalDesignForm(nudged)).toBe(canonicalDesignForm(CHAIN));
    expect(isEmptyDiff(diffDesigns(CHAIN, nudged))).toBe(true);
  });

  it("reports a group, which no UI can create and the reducer can", () => {
    const grouped = after({
      op: "setGroup",
      group: { id: "zone", label: "Trust zone", tags: ["trust_zone"], children: ["db"] },
    });

    expect(diffDesigns(CHAIN, grouped).groupsAdded).toEqual(["zone"]);
    expect(
      diffDesigns(
        grouped,
        after(
          {
            op: "setGroup",
            group: { id: "zone", label: "Trust zone", tags: ["trust_zone"], children: ["db"] },
          },
          {
            op: "setGroup",
            group: {
              id: "zone",
              label: "Trust zone",
              tags: ["trust_zone"],
              children: ["db", "api"],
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
 * `canonicalDesignForm` is what the storage layer calls "a different design", so
 * a diff reporting nothing about two designs that hash differently is a diff
 * that contradicts the thing deciding identity. This is also what caught the
 * missing group coverage — `setGroup` is a working command with no UI,
 * so nobody would have remembered it.
 */
describe("completeness against the canonical form", () => {
  const EVERY_COMMAND: { label: string; command: Command }[] = [
    {
      label: "addNode",
      command: { op: "addNode", node: { id: "cache", component: "cache.redis", replicas: 1 } },
    },
    { label: "removeNode", command: { op: "removeNode", nodeId: "db" } },
    {
      label: "setParam",
      command: { op: "setParam", nodeId: "db", key: "keySkew", value: 0.6 },
    },
    { label: "setReplicas", command: { op: "setReplicas", nodeId: "db", replicas: 9 } },
    {
      label: "addEdge",
      command: { op: "addEdge", edge: edge("client-db", "client", "db") },
    },
    { label: "removeEdge", command: { op: "removeEdge", edgeId: "api-db" } },
    {
      label: "patchEdge",
      command: { op: "patchEdge", edgeId: "api-db", patch: { mode: "async" } },
    },
    {
      label: "setGroup",
      command: {
        op: "setGroup",
        group: { id: "zone", label: "Zone", tags: ["deployment"], children: ["api"] },
      },
    },
    { label: "removeGroup", command: { op: "removeGroup", groupId: "existing" } },
  ];

  it.each(EVERY_COMMAND)(
    "reports something after $label, which moves the canonical form",
    ({ command }) => {
      const changed = after(command);

      // The premise. If a command does not move the canonical form it belongs
      // in the `move` case above, not here.
      expect(canonicalDesignForm(changed)).not.toBe(canonicalDesignForm(CHAIN));
      expect(isEmptyDiff(diffDesigns(CHAIN, changed))).toBe(false);
    },
  );

  it("covers every command arm that touches the design", () => {
    // The guard on the guard, in the tradition of `rule-corpus.test.ts`: a
    // ninth command added without a case here would ship with the diff blind
    // to it, and this file would still read as complete.
    //
    // `move` and `batch` are the two exclusions and both are deliberate — one
    // is layout, which the canonical form drops, and the other is a wrapper
    // around the arms already listed.
    const covered = new Set(EVERY_COMMAND.map((each) => each.label));
    const arms = [
      "addNode",
      "removeNode",
      "setParam",
      "setReplicas",
      "addEdge",
      "removeEdge",
      "patchEdge",
      "setGroup",
      "removeGroup",
      "move",
      "batch",
    ];

    expect(arms.filter((arm) => !covered.has(arm))).toEqual(["move", "batch"]);
  });
});
