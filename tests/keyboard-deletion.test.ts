import { describe, expect, it } from "vitest";

import { deletionFor } from "@/board/interaction/keyboard-controls";
import { applyCommand } from "@/design/commands";

import type { Design } from "@/engine/schema";

/**
 * What Delete dispatches, given a selection.
 *
 * The listener itself is `window` plumbing and the suite runs with no DOM, so
 * the decision is pure and tested here while the wiring is not. That split is
 * the point rather than a workaround: the two rules that can actually go wrong
 * — the ordering, and the stale filter — are both decisions about a design.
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
});

const selection = (nodes: string[], edges: string[]) => ({
  nodes: new Set(nodes),
  edges: new Set(edges),
});

describe("deletionFor", () => {
  it("names nothing when the selection is empty", () => {
    expect(deletionFor(design(), selection([], []))).toBeUndefined();
  });

  it("puts every edge before every node", () => {
    // The ordering rule, and the reason is the next test.
    const deletion = deletionFor(design(), selection(["api"], ["api-db"]));

    expect(deletion?.commands.map((command) => command.op)).toEqual(["removeEdge", "removeNode"]);
  });

  it("survives a selection holding a node and its own edge", () => {
    /*
     * The case that fails the other way round. `removeNode` cascades the edges
     * attached to it, so nodes-first leaves `removeEdge` pointing at an id that
     * no longer exists — and `requireEdge` throws rather than shrugging. A
     * marquee across two connected nodes produces exactly this selection.
     */
    const deletion = deletionFor(design(), selection(["api", "db"], ["api-db"]));
    if (!deletion) throw new Error("expected a deletion");

    const applied = deletion.commands.reduce(
      (document, command) => applyCommand(document, command).design,
      design(),
    );

    expect(applied.nodes.map((node) => node.id)).toEqual(["client"]);
    expect(applied.edges).toEqual([]);
  });

  it("cascades the edges of a node deleted on its own", () => {
    const deletion = deletionFor(design(), selection(["api"], []));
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
    const deletion = deletionFor(design(), selection(["ghost"], ["vanished"]));

    expect(deletion).toBeUndefined();
  });

  it("keeps the live half of a partly stale selection", () => {
    const deletion = deletionFor(design(), selection(["api", "ghost"], []));

    expect(deletion?.commands).toEqual([{ op: "removeNode", nodeId: "api" }]);
  });

  it("counts what it deleted, for the history entry", () => {
    expect(deletionFor(design(), selection(["api"], []))?.label).toBe("deleted 1 node");
    expect(deletionFor(design(), selection(["api", "db"], ["api-db"]))?.label).toBe(
      "deleted 2 nodes · 1 edge",
    );
  });
});
