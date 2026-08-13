import { describe, expect, it } from "vitest";

import {
  deleteSelection,
  groupNodes,
  ungroupSelection,
} from "@/board/interaction/keyboard-controls";
import { applyCommand } from "@/design/commands";

import type { Design } from "@/design/design";

/**
 * What Delete and Cmd/Ctrl+G dispatch, given a selection.
 *
 * The listeners themselves are `window` plumbing and the suite runs with no
 * DOM, so the decisions are pure and tested here while the wiring is not.
 * That split is the point rather than a workaround: the rules that can
 * actually go wrong — ordering, the stale filter, the two-node minimum — are
 * all decisions about a design, not about an event listener.
 */

const design = (): Design => ({
  schema: "sdc/design@1",
  id: "design-1",
  title: "Deletions",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "db", component: "storage.nosql", replicas: 1 },
  ],
  edges: [
    { id: "client-api", from: { node: "client" }, to: { node: "api" }, mode: "sync", fanout: 1 },
    { id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 },
  ],
  groups: [{ id: "zone", label: "Zone", tags: [], children: ["api", "db"] }],
});

const selection = (nodes: string[], edges: string[], groups: string[] = []) => ({
  nodes: new Set(nodes),
  edges: new Set(edges),
  groups: new Set(groups),
});

describe("deleteSelection", () => {
  it("names nothing when the selection is empty", () => {
    expect(deleteSelection(design(), selection([], []))).toBeUndefined();
  });

  it("puts every edge before every node", () => {
    // The ordering rule, and the reason is the next test.
    const deletion = deleteSelection(design(), selection(["api"], ["api-db"]));

    expect(deletion?.commands.map((command) => command.op)).toEqual(["removeEdge", "removeNode"]);
  });

  it("survives a selection holding a node and its own edge", () => {
    /*
     * The case that fails the other way round. `removeNode` cascades the edges
     * attached to it, so nodes-first leaves `removeEdge` pointing at an id that
     * no longer exists — and `requireEdge` throws rather than shrugging. A
     * marquee across two connected nodes produces exactly this selection.
     */
    const deletion = deleteSelection(design(), selection(["api", "db"], ["api-db"]));
    if (!deletion) throw new Error("expected a deletion");

    const applied = deletion.commands.reduce(
      (document, command) => applyCommand(document, command).design,
      design(),
    );

    expect(applied.nodes.map((node) => node.id)).toEqual(["client"]);
    expect(applied.edges).toEqual([]);
  });

  it("cascades the edges of a node deleted on its own", () => {
    const deletion = deleteSelection(design(), selection(["api"], []));
    if (!deletion) throw new Error("expected a deletion");

    const applied = deletion.commands.reduce(
      (document, command) => applyCommand(document, command).design,
      design(),
    );

    // Both edges touched `api`, so both go — an edge with a missing endpoint is
    // an invalid design rather than a lesser one.
    expect(applied.edges).toEqual([]);
    expect(applied.nodes.map((node) => node.id)).toEqual(["client", "db"]);
  });

  it("drops ids the design no longer has", () => {
    // A selection outlives what it names: the history timeline can move the
    // document under one. Unfiltered, this throws in `requireNode`.
    const deletion = deleteSelection(design(), selection(["ghost"], ["vanished"]));

    expect(deletion).toBeUndefined();
  });

  it("keeps the live half of a partly stale selection", () => {
    const deletion = deleteSelection(design(), selection(["api", "ghost"], []));

    expect(deletion?.commands).toEqual([{ op: "removeNode", nodeId: "api" }]);
  });

  it("counts what it deleted, for the history entry", () => {
    expect(deleteSelection(design(), selection(["api"], []))?.label).toBe("deleted 1 node");
    expect(deleteSelection(design(), selection(["api", "db"], ["api-db"]))?.label).toBe(
      "deleted 2 nodes · 1 edge",
    );
  });

  it("dissolves a selected group rather than deleting it", () => {
    const deletion = deleteSelection(design(), selection([], [], ["zone"]));

    expect(deletion?.commands).toEqual([{ op: "removeGroup", groupId: "zone" }]);
    expect(deletion?.label).toBe("dissolved 1 group");
  });

  it("words a mixed selection with both verbs", () => {
    const deletion = deleteSelection(design(), selection(["api"], [], ["zone"]));

    expect(deletion?.label).toBe("deleted 1 node, dissolved 1 group");
  });

  it("drops a stale group id the same way it drops stale nodes and edges", () => {
    const deletion = deleteSelection(design(), selection([], [], ["ghost"]));

    expect(deletion).toBeUndefined();
  });
});

describe("groupNodes", () => {
  it("names nothing for fewer than two nodes", () => {
    expect(groupNodes(design(), selection(["api"], []), "new-group")).toBeUndefined();
    expect(groupNodes(design(), selection([], []), "new-group")).toBeUndefined();
  });

  it("boxes two or more selected nodes into a new group", () => {
    const grouping = groupNodes(design(), selection(["client", "api"], []), "new-group");

    expect(grouping).toEqual({
      command: {
        op: "setGroup",
        group: { id: "new-group", label: "New group", tags: [], children: ["client", "api"] },
      },
      groupId: "new-group",
      label: "grouped 2 nodes",
    });
  });

  it("drops ids the design no longer has before counting", () => {
    const grouping = groupNodes(design(), selection(["client", "api", "ghost"], []), "new-group");

    expect(grouping?.command).toEqual({
      op: "setGroup",
      group: { id: "new-group", label: "New group", tags: [], children: ["client", "api"] },
    });
  });

  it("produces a command `setGroup` accepts", () => {
    const grouping = groupNodes(design(), selection(["client", "api"], []), "new-group");
    if (!grouping) throw new Error("expected a grouping");

    const applied = applyCommand(design(), grouping.command).design;

    expect(applied.groups?.find((group) => group.id === "new-group")?.children).toEqual([
      "client",
      "api",
    ]);
  });
});

/**
 * Reaching a group through a node it contains is the half worth testing.
 *
 * Selecting a group at all means clicking its own region, away from every node
 * in it — a small target on a tight group and no target at all on one whose
 * members fill it. So the selection that actually asks to ungroup is usually a
 * NODE, and the group has to be found from it.
 */
describe("ungroupSelection", () => {
  it("dissolves a group that is itself selected", () => {
    expect(ungroupSelection(design(), selection([], [], ["zone"]))?.commands).toEqual([
      { op: "removeGroup", groupId: "zone" },
    ]);
  });

  it("dissolves the group a selected NODE is in", () => {
    expect(ungroupSelection(design(), selection(["api"], []))?.commands).toEqual([
      { op: "removeGroup", groupId: "zone" },
    ]);
  });

  it("hands back the members, so what you dissolved stays in your hands", () => {
    expect(ungroupSelection(design(), selection(["api"], []))?.nodeIds).toEqual(["api", "db"]);
  });

  it("dissolves a group once when both it and one of its nodes are selected", () => {
    const dissolution = ungroupSelection(design(), selection(["api"], [], ["zone"]));

    expect(dissolution?.commands).toEqual([{ op: "removeGroup", groupId: "zone" }]);
    expect(dissolution?.label).toBe("dissolved 1 group");
  });

  it("does nothing for a selection that touches no group", () => {
    expect(ungroupSelection(design(), selection(["client"], []))).toBeUndefined();
  });

  it("does nothing for an empty selection", () => {
    expect(ungroupSelection(design(), selection([], []))).toBeUndefined();
  });

  it("dissolves every group the selection reaches", () => {
    const twoGroups: Design = {
      ...design(),
      groups: [
        { id: "zone", label: "Zone", tags: [], children: ["api", "db"] },
        { id: "edge", label: "Edge", tags: [], children: ["client"] },
      ],
    };
    const dissolution = ungroupSelection(twoGroups, selection(["api", "client"], []));

    expect(dissolution?.commands).toEqual([
      { op: "removeGroup", groupId: "zone" },
      { op: "removeGroup", groupId: "edge" },
    ]);
    expect(dissolution?.label).toBe("dissolved 2 groups");
  });

  it("produces commands the reducer accepts", () => {
    const dissolution = ungroupSelection(design(), selection(["api"], []));
    if (!dissolution) throw new Error("expected a dissolution");

    const applied = dissolution.commands.reduce(
      (document, command) => applyCommand(document, command).design,
      design(),
    );

    // Organisational only — the nodes survive, ungrouped.
    expect(applied.groups ?? []).toEqual([]);
    expect(applied.nodes.map((node) => node.id)).toEqual(["client", "api", "db"]);
  });
});
