import { findCriticalPathEdgeIds } from "kzkt/simulation/critical-path";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";
import type { EdgeState } from "kzkt/simulation/output";

/** No failures and no working: the fields these cases do not read. */
const NOTHING_FAILS = {
  errorRate: 0,
  errorBreakdown: { breakerRejectedRate: 0, targetFailedRate: 0, timedOutRate: 0 },
};
const NO_WORKING = { equation: "", terms: [], result: 0 };
const UNREAD = {
  ...NOTHING_FAILS,
  derivations: { baseRps: NO_WORKING, amplification: NO_WORKING, errorRate: NO_WORKING },
};

/**
 * The walk that turns `setsCallerWait` into a path.
 *
 * Built from hand-written `EdgeState`s rather than a solve, because what is
 * under test is the graph walk, not the waits — a real design would couple this
 * to whichever design happens to produce the branch shape needed, and the
 * interesting shapes (a flagged side branch, a cycle) are awkward to provoke
 * through the solver on purpose.
 */

const design = (edges: [string, string, string][]): Design => ({
  title: "Paths",
  nodes: [],
  edges: edges.map(([id, from, to]) => ({
    id,
    from: { nodeId: from },
    to: { nodeId: to },
    mode: "sync",
    fanout: 1,
  })),
});

/** Only the two fields the walk reads; the rest of `EdgeState` is noise here. */
const state = (setsP99: boolean): EdgeState => ({
  attemptedRps: 1,
  baseRps: 1,
  amplification: 1,
  timeoutRate: 0,
  holdsCallerPool: false,
  ...UNREAD,
  callerWaitMs: { p50: 1, p99: 1 },
  setsCallerWait: { p50: setsP99, p99: setsP99 },
});

describe("findCriticalPathEdgeIds", () => {
  it("follows the flags from the source", () => {
    const graph = design([
      ["a", "client", "api"],
      ["b", "api", "db"],
    ]);

    expect([
      ...findCriticalPathEdgeIds(graph, { a: state(true), b: state(true) }, new Set(["client"])),
    ]) //
      .toEqual(["a", "b"]);
  });

  it("takes every flagged edge out of one node, not just the first", () => {
    /*
     * A fan-out on the path, which nothing here covered until `criticalPathEdges`
     * stopped scanning every edge per step and started grouping them by source
     * (2026-09-03). Grouping is exactly the change that could quietly return one
     * edge where there were three, and a suite that cannot tell those apart is
     * not covering the walk — a mutation returning only the first outgoing edge
     * passed all six of the tests here.
     */
    const graph = design([
      ["in", "client", "api"],
      ["fan-1", "api", "ledger"],
      ["fan-2", "api", "records"],
      ["fan-3", "api", "search"],
      ["deep", "records", "replica"],
    ]);

    const flagged = {
      in: state(true),
      "fan-1": state(true),
      "fan-2": state(true),
      "fan-3": state(true),
      deep: state(true),
    };

    expect([...findCriticalPathEdgeIds(graph, flagged, new Set(["client"]))].sort()).toEqual([
      "deep",
      "fan-1",
      "fan-2",
      "fan-3",
      "in",
    ]);
  });

  it("leaves out a flagged edge nothing reaches", () => {
    /*
     * THE case this module exists for.
     *
     * `side` is flagged, honestly: of everything `orphan` calls, that is the one
     * it waits on. But no traffic reaches `orphan`, so it is on no path from a
     * source — and drawing it would put a second highlighted chain on the board
     * next to the real one. `setsCallerWait` is a spanning forest; this is the
     * line that stops the board reporting it as a path.
     */
    const graph = design([
      ["a", "client", "api"],
      ["side", "orphan", "elsewhere"],
    ]);

    const path = findCriticalPathEdgeIds(
      graph,
      { a: state(true), side: state(true) },
      new Set(["client"]),
    );

    expect([...path]).toEqual(["a"]);
  });

  it("stops where the flags stop", () => {
    // `api` waits on `fast`, not on `slow`, so the path ends at `fast`.
    const graph = design([
      ["a", "client", "api"],
      ["fast", "api", "cache"],
      ["slow", "api", "db"],
    ]);

    const path = findCriticalPathEdgeIds(
      graph,
      { a: state(true), fast: state(true), slow: state(false) },
      new Set(["client"]),
    );

    expect([...path].sort()).toEqual(["a", "fast"]);
  });

  it("terminates on a cycle", () => {
    // The flagged set is a subgraph of the design, so it inherits its cycles.
    const graph = design([
      ["a", "client", "api"],
      ["loop", "api", "worker"],
      ["back", "worker", "api"],
    ]);

    const path = findCriticalPathEdgeIds(
      graph,
      { a: state(true), loop: state(true), back: state(true) },
      new Set(["client"]),
    );

    expect([...path].sort()).toEqual(["a", "back", "loop"]);
  });

  it("walks from every source a workload declares", () => {
    const graph = design([
      ["a", "web", "api"],
      ["b", "batch", "db"],
    ]);

    const path = findCriticalPathEdgeIds(
      graph,
      { a: state(true), b: state(true) },
      new Set(["web", "batch"]),
    );

    expect([...path].sort()).toEqual(["a", "b"]);
  });

  it("is empty before a solve has flagged anything", () => {
    const graph = design([["a", "client", "api"]]);

    expect(findCriticalPathEdgeIds(graph, {}, new Set(["client"])).size).toBe(0);
  });
});

describe("findCriticalPathEdgeIds for one request class", () => {
  /** An edge flagged on the headline, and only for the classes named. */
  const classState = (flaggedFor: readonly string[]): EdgeState => {
    const perClass = (requestClassId: string) => ({
      attemptedRps: 1,
      baseRps: 1,
      timeoutRate: 0,
      ...NOTHING_FAILS,
      waitMs: { p50: 1, p99: 1 },
      setsCallerWait: {
        p50: flaggedFor.includes(requestClassId),
        p99: flaggedFor.includes(requestClassId),
      },
    });
    return {
      ...state(true),
      byRequestClass: { read: perClass("read"), write: perClass("write") },
    };
  };

  const graph = design([
    ["in", "client", "api"],
    ["cache", "api", "cache"],
    ["db", "api", "db"],
  ]);
  const edges = {
    in: classState(["read", "write"]),
    cache: classState(["read"]),
    db: classState(["write"]),
  };

  it("walks the flags of the class it is given", () => {
    expect([...findCriticalPathEdgeIds(graph, edges, new Set(["client"]), "write")]).toEqual([
      "in",
      "db",
    ]);
  });

  it("walks the headline flags with no class", () => {
    expect(findCriticalPathEdgeIds(graph, edges, new Set(["client"]))).toEqual(
      new Set(["in", "cache", "db"]),
    );
  });
});
