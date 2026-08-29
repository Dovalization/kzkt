import { describe, expect, it } from "vitest";

import { edgeMarkList } from "@/board/edge-marks";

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
