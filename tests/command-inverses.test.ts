import { describe, expect, it } from "vitest";

import { applyCommand } from "@/design/commands";
import { canonicalDesignForm } from "@/design/content-hash";

import type { Design, Edge, Group, NodeInstance } from "@/design/design";
import type { Command } from "@/design/history";

/**
 * Phase 15's central property: apply a command, apply its inverse, and land on
 * a design deep-equal to the one you started from — per command, not in
 * aggregate, because an aggregate check passes while two errors cancel.
 *
 * `toStrictEqual` rather than `toEqual` throughout, deliberately. The
 * distinctions that matter most here are exactly the ones `toEqual` forgives:
 * `params: {}` where `params` was absent, and a `layout` key that came back
 * pinned when it should have gone. Both are "equivalent" designs and neither is
 * the same design — the first moves the content hash, which would make undo
 * change a document's identity.
 */

const node = (id: string, extra: Partial<NodeInstance> = {}): NodeInstance => ({
  id,
  component: "compute.app_server",
  replicas: 1,
  ...extra,
});

const edge = (id: string, from: string, to: string): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout: { bySegment: { default: 1 } },
});

const group = (id: string, children: string[], extra: Partial<Group> = {}): Group => ({
  id,
  label: id,
  tags: [],
  children,
  ...extra,
});

const design = (parts: Partial<Design> = {}): Design => ({
  schema: "sdc/design@1",
  id: "design-1",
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

/**
 * Two assertions, because "the same design" is two questions here.
 *
 * `canonicalDesignForm` answers the one that matters: identity. It is
 * order-independent since Phase 15 sorted id-bearing arrays, which is exactly
 * what lets an inverse re-add a node by appending without the design becoming a
 * different document. Comparing raw objects instead would fail on that append
 * while claiming a problem that is not one.
 *
 * `layout` is checked separately because the canonical form drops it — it is a
 * sidecar, outside identity — and an inverse that forgot to restore a position,
 * or pinned a node that had never been pinned, would otherwise pass unnoticed.
 */
const itRoundTrips = (what: string, start: Design, command: Command) => {
  it(what, () => {
    const back = roundTrip(start, command);

    expect(canonicalDesignForm(back)).toBe(canonicalDesignForm(start));
    expect(back.layout).toStrictEqual(start.layout);
  });
};

describe("every command's inverse round-trips", () => {
  itRoundTrips("addNode", design(), { op: "addNode", node: node("cache") });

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

  itRoundTrips("addEdge", design(), { op: "addEdge", edge: edge("db-api", "db", "api") });

  itRoundTrips("removeEdge", design(), { op: "removeEdge", edgeId: "api-db" });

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
        group("nested", [], { parent: "inner" }),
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
