import { describe, expect, it } from "vitest";

import { edgeAnnotations, edgeMarkList } from "@/board/edge-marks";

import type { Edge } from "kzkt/design/design";

const edge = (extra: Partial<Edge> = {}): Edge => ({
  id: "orders-records",
  from: { node: "orders" },
  to: { node: "records" },
  mode: "sync",
  fanout: 1,
  ...extra,
});

describe("edgeMarkList", () => {
  // A mark on every edge marks none of them; sync and unflagged is the norm.
  it("gives an ordinary edge no marks at all", () => {
    expect(edgeMarkList(edge(), false)).toEqual([]);
  });

  it("puts a finding in slot 0, which is the slot that never moves", () => {
    expect(edgeMarkList(edge(), true)).toEqual(["finding"]);
    expect(edgeMarkList(edge({ mode: "async" }), true)).toEqual(["finding", "async"]);
  });

  it("marks a fire-and-forget edge async", () => {
    expect(edgeMarkList(edge({ mode: "async" }), false)).toEqual(["async"]);
  });

  /*
   * The case the async mark used to LIE about. An awaited async edge widens
   * `waitEligibleEdges` and is walked exactly as a synchronous call, so it can
   * sit on the critical path — while a disc saying "the caller does not wait"
   * sat on it.
   */
  it("distinguishes an awaited async edge from a fire-and-forget one", () => {
    expect(edgeMarkList(edge({ mode: "async", awaited: true }), false)).toEqual(["awaited"]);
    expect(edgeMarkList(edge({ mode: "async", awaited: true }), true)).toEqual([
      "finding",
      "awaited",
    ]);
  });

  // `awaited` is a no-op on a sync edge — it is already awaited by definition.
  it("says nothing about awaited when the edge is already synchronous", () => {
    expect(edgeMarkList(edge({ awaited: true }), false)).toEqual([]);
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
    from: { node: "a" },
    to: { node: "b" },
    mode: "sync",
    fanout: 1,
    ...patch,
  });

  it("says nothing about an edge nobody annotated", () => {
    // Which is most of them. The density control the dropped chip did not have.
    expect(edgeAnnotations(edge())).toEqual([]);
  });

  it("marks a network cost as an addition rather than a total", () => {
    // `+` is the whole difference between "this hop costs 70ms" and "this call
    // takes 70ms", and only one of those is true.
    expect(edgeAnnotations(edge({ networkMs: 70 }))).toEqual([{ key: "network", text: "+70ms" }]);
  });

  it("does not draw a hop declared at zero", () => {
    // Zero says exactly what absent says, so a mark for it would put text on
    // the board for a statement with no content.
    expect(edgeAnnotations(edge({ networkMs: 0 }))).toEqual([]);
  });

  it("gives the name the first row, so a cost never displaces it", () => {
    // Rows are counted per edge rather than per annotation kind, so a cost-only
    // edge sits where a name would rather than leaving a gap for one it has
    // not got — and an edge that gains a name does not shift its cost.
    expect(edgeAnnotations(edge({ label: "charge card", networkMs: 70 }))).toEqual([
      { key: "name", text: "charge card" },
      { key: "network", text: "+70ms" },
    ]);
  });
});
