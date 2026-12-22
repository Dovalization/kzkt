import {
  buildEdgeDisplayName,
  formatEdgeDisplayName,
  getEdgeDisplayName,
} from "kzkt/design/display-name";
import { describe, expect, it } from "vitest";

import type { Edge } from "kzkt/design/design";

const edge = (id: string, from: string, to: string, overrides: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...overrides,
});

const nameNode = (nodeId: string): string => nodeId.toUpperCase();

const REQUEST_CLASSES = [
  { id: "orders", label: "Orders" },
  { id: "history", label: "Order history" },
];

const nameAll = (edges: readonly Edge[]): string[] =>
  edges.map((each) =>
    formatEdgeDisplayName(buildEdgeDisplayName(each, edges, nameNode, REQUEST_CLASSES)),
  );

describe("an edge's display name", () => {
  it("is its ends, and its label does not change that", () => {
    const labelled = edge("ab", "a", "b", { label: "reads" });

    expect(buildEdgeDisplayName(labelled, [labelled], nameNode, REQUEST_CLASSES)).toEqual({
      ends: "A → B",
    });
  });

  it("never tells two edges apart by their labels", () => {
    const edges = [edge("reads", "a", "b", { label: "reads" }), edge("writes", "a", "b")];

    expect(nameAll(edges)).toEqual(["A → B · 1 of 2", "A → B · 2 of 2"]);
  });

  it("tells edges with the same ends apart by what each carries", () => {
    const edges = [edge("everything", "a", "b"), edge("orders", "a", "b", { carries: ["orders"] })];

    expect(nameAll(edges)).toEqual(["A → B · Orders, Order history", "A → B · Orders"]);
  });

  it("says that the basis is what the edge carries", () => {
    const orders = edge("orders", "a", "b", { carries: ["orders"] });
    const edges = [edge("everything", "a", "b"), orders];

    expect(buildEdgeDisplayName(orders, edges, nameNode, REQUEST_CLASSES)).toEqual({
      ends: "A → B",
      qualifier: { text: "Orders", basis: "carries" },
    });
  });

  it("reads an absent carries as every class, so it matches an edge that names them all", () => {
    const edges = [
      edge("implicit", "a", "b"),
      edge("explicit", "a", "b", { carries: ["history", "orders"], mode: "async" }),
    ];

    expect(nameAll(edges)).toEqual(["A → B · Sync", "A → B · Async"]);
  });

  it("tells edges that carry the same apart by their kind, with awaited as a kind of its own", () => {
    const edges = [
      edge("sent", "a", "b", { mode: "async" }),
      edge("awaited", "a", "b", { mode: "async", awaited: true }),
    ];

    expect(nameAll(edges)).toEqual(["A → B · Async", "A → B · Awaited"]);
  });

  it("counts in document order among the edges that nothing else tells apart", () => {
    const edges = [
      edge("first", "a", "b"),
      edge("orders", "a", "b", { carries: ["orders"] }),
      edge("second", "a", "b"),
    ];

    expect(nameAll(edges)).toEqual(["A → B · 1 of 2", "A → B · Orders", "A → B · 2 of 2"]);
  });

  it("names a class the workload does not declare by its id", () => {
    const edges = [edge("everything", "a", "b"), edge("gone", "a", "b", { carries: ["gone"] })];

    expect(nameAll(edges)).toEqual(["A → B · Orders, Order history", "A → B · gone"]);
  });

  it("treats the reverse direction as another connection", () => {
    const forward = edge("forward", "a", "b");
    const edges = [forward, edge("back", "b", "a")];

    expect(buildEdgeDisplayName(forward, edges, nameNode, REQUEST_CLASSES)).toEqual({
      ends: "A → B",
    });
  });

  it("is a short id for an edge the design does not hold", () => {
    expect(
      getEdgeDisplayName("0123456789abcdef", { nodes: [], edges: [] }, new Map(), REQUEST_CLASSES),
    ).toBe("01234567");
  });
});
