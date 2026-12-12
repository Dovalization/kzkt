import { describe, expect, it } from "vitest";

import { buildEdgeAnnotations, buildEdgeBadgeKinds } from "@/board/edge-badges";

import type { Edge } from "kzkt/design/design";

const edge = (extra: Partial<Edge> = {}): Edge => ({
  id: "orders-records",
  from: { nodeId: "orders" },
  to: { nodeId: "records" },
  mode: "sync",
  fanout: 1,
  ...extra,
});

describe("buildEdgeBadgeKinds", () => {
  // A mark on every edge marks none of them; sync and unflagged is the norm.
  it("gives an ordinary edge no marks at all", () => {
    expect(buildEdgeBadgeKinds(edge(), false)).toEqual([]);
  });

  it("puts a finding in slot 0, which is the slot that never moves", () => {
    expect(buildEdgeBadgeKinds(edge(), true)).toEqual(["finding"]);
    expect(buildEdgeBadgeKinds(edge({ mode: "async" }), true)).toEqual(["finding", "async"]);
  });

  it("marks a fire-and-forget edge async", () => {
    expect(buildEdgeBadgeKinds(edge({ mode: "async" }), false)).toEqual(["async"]);
  });

  /*
   * The case the async mark used to LIE about. An awaited async edge widens
   * `waitEligibleEdges` and is walked exactly as a synchronous call, so it can
   * sit on the critical path — while a disc saying "the caller does not wait"
   * sat on it.
   */
  it("distinguishes an awaited async edge from a fire-and-forget one", () => {
    expect(buildEdgeBadgeKinds(edge({ mode: "async", awaited: true }), false)).toEqual(["awaited"]);
    expect(buildEdgeBadgeKinds(edge({ mode: "async", awaited: true }), true)).toEqual([
      "finding",
      "awaited",
    ]);
  });

  // `awaited` is a no-op on a sync edge — it is already awaited by definition.
  it("says nothing about awaited when the edge is already synchronous", () => {
    expect(buildEdgeBadgeKinds(edge({ awaited: true }), false)).toEqual([]);
  });
});

describe("what an edge says about itself", () => {
  /**
   * Two annotations, both authored, both sparse — the exception to "anything
   * worth seeing on an edge already raises a rule" that `Edge.label` earned and
   * `networkMs` earns the same way: a cross-region hop is a legitimate design,
   * so nothing fires on the number. What fires is a timeout that cannot fit
   * inside it, which is a different claim and a different rule.
   */
  const edge = (patch: Partial<Edge> = {}): Edge => ({
    id: "e",
    from: { nodeId: "a" },
    to: { nodeId: "b" },
    mode: "sync",
    fanout: 1,
    ...patch,
  });

  it("says nothing about an edge nobody annotated", () => {
    // Which is most of them. The density control the dropped chip did not have.
    expect(buildEdgeAnnotations(edge())).toEqual([]);
  });

  it("marks a network cost as an addition rather than a total", () => {
    // `+` is the whole difference between "this hop costs 70ms" and "this call
    // takes 70ms", and only one of those is true.
    expect(buildEdgeAnnotations(edge({ networkMs: 70 }))).toEqual([
      { key: "network", text: "+70ms" },
    ]);
  });

  it("does not draw a hop declared at zero", () => {
    // Zero says exactly what absent says, so a mark for it would put text on
    // the board for a statement with no content.
    expect(buildEdgeAnnotations(edge({ networkMs: 0 }))).toEqual([]);
  });

  it("gives the name the first row, so a cost never displaces it", () => {
    // Rows are counted per edge rather than per annotation kind, so a cost-only
    // edge sits where a name would rather than leaving a gap for one it has
    // not got — and an edge that gains a name does not shift its cost.
    expect(buildEdgeAnnotations(edge({ label: "charge card", networkMs: 70 }))).toEqual([
      { key: "label", text: "charge card" },
      { key: "network", text: "+70ms" },
    ]);
  });
});
