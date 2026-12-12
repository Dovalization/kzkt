import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { SolveInput } from "kzkt/simulation/output";

/**
 * `EdgeState.callerWaitMs`, and whether it is honest.
 *
 * The number is RECONSTRUCTED in `edge-states` rather than plumbed out of the
 * recursive walk in `resolve` — same inputs, same `maxOfN` → `waitMsFor`, but a
 * second call site. So the property that matters is not "is the arithmetic
 * plausible" but "does it equal what the walk actually used", and that is
 * checkable exactly: a node's `callWaitMs` IS the max of its sync children's
 * waits, so the two must agree to the digit.
 *
 * Single-request class designs for the cross-check, deliberately. Both sides
 * collapse to a worst request class independently — `latencyP99BreakdownMs` takes the
 * request class that produced `latencyMs`, and `callerWaitMs` takes the request class
 * that waits longest on that edge — and with two request classes those can be
 * different request classes, so the identity is only exact when there is one. That
 * collapse is documented on `EdgeState`; this fixes the arithmetic underneath
 * it.
 */

const REGISTRY = buildComponentRegistry();
const components = { components: REGISTRY };

const edge = (id: string, from: string, to: string, patch: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...patch,
});

const designOf = (nodes: Design["nodes"], edges: Edge[]): Design => ({
  title: "Waits",
  nodes,
  edges,
});

const at = (design: Design, trafficFactor: number): SolveInput => ({
  design,
  workload: buildDefaultWorkload("client"),
  registryVersion: "test",
  trafficFactor,
});

/** A client into an app server that calls two stores of unequal weight. */
const branching = (): Design =>
  designOf(
    [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 6 },
      { id: "fast", componentId: "nosql-store", replicas: 8 },
      { id: "slow", componentId: "nosql-store", replicas: 1 },
    ],
    [
      edge("client-api", "client", "api"),
      edge("api-fast", "api", "fast"),
      edge("api-slow", "api", "slow", { fanout: 3 }),
    ],
  );

describe("callerWaitMs", () => {
  it("equals the walk's own callWaitMs at the node that waits", () => {
    // The identity that makes this honest rather than merely additional.
    const design = branching();
    const result = solve(at(design, 6), components);

    const waits = design.edges
      .filter((each) => each.from.nodeId === "api")
      .map((each) => result.edges[each.id]?.callerWaitMs?.p99 ?? 0);

    expect(Math.max(...waits)).toBeCloseTo(
      result.nodes.api?.latencyP99BreakdownMs?.callWaitMs ?? -1,
      9,
    );
  });

  it("holds at both ends of the traffic range", () => {
    const design = branching();

    [0.5, 1, 4, 12, 40].forEach((factor) => {
      const result = solve(at(design, factor), components);
      const waits = design.edges
        .filter((each) => each.from.nodeId === "api")
        .map((each) => result.edges[each.id]?.callerWaitMs?.p99 ?? 0);

      expect(Math.max(...waits), `at ${String(factor)}x`).toBeCloseTo(
        result.nodes.api?.latencyP99BreakdownMs?.callWaitMs ?? -1,
        9,
      );
    });
  });

  it("marks exactly one sibling as the one the caller waits on", () => {
    const result = solve(at(branching(), 6), components);
    const critical = ["api-fast", "api-slow"].filter(
      (id) => result.edges[id]?.setsCallerWait?.p99 === true,
    );

    expect(critical).toEqual(["api-slow"]);
  });

  it("costs the caller more than its target takes, when the edge fans out", () => {
    /*
     * The measurement that justifies the whole field, and it is counterintuitive
     * enough to be worth fixing: a caller can wait LONGER on the faster store.
     *
     * `wide` has 24 replicas and answers in 27 ms; `narrow` has two and takes
     * 36 ms. But the edge into `wide` fans out to 8 parallel calls, and a
     * request needing all 8 waits for the slowest — `maxOfN` requantiles at
     * q^(1/8) — so the caller waits 46.1 ms on it against 36.0 ms on the slower
     * one. Reading the target's own latency off the two nodes would have ranked
     * them the other way round.
     *
     * This is why an edge needs a number of its own rather than borrowing its
     * target's, and it is the argument for `callerWaitMs` over any per-node
     * reading.
     *
     * **Both stores are healthy here, and until 2026-08-31 neither was.** The
     * fixture used to run a 24-replica store at 200% utilisation, because the
     * leader bound capped it at four machines' worth and its "answers in 180 ms"
     * was congestion rather than speed. The reversal it demonstrated was real
     * and the reason for it was not: `wide` was not the faster store, it was the
     * more overloaded one. With reads no longer leader-bound it is genuinely
     * fast, and the fan-out has to do the work on its own — which is the claim
     * this test was always making.
     */
    const design = designOf(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6 },
        { id: "wide", componentId: "nosql-store", replicas: 24 },
        { id: "narrow", componentId: "nosql-store", replicas: 2 },
      ],
      [
        edge("client-api", "client", "api"),
        edge("api-wide", "api", "wide", { fanout: 8 }),
        edge("api-narrow", "api", "narrow"),
      ],
    );
    const result = solve(at(design, 6), components);

    const wideWait = result.edges["api-wide"]?.callerWaitMs?.p99 ?? 0;
    const narrowWait = result.edges["api-narrow"]?.callerWaitMs?.p99 ?? 0;

    // The faster node, and the longer wait — which is the whole point.
    expect(result.nodes.wide?.latencyP99Ms ?? 0).toBeLessThan(
      result.nodes.narrow?.latencyP99Ms ?? 0,
    );
    expect(wideWait).toBeGreaterThan(result.nodes.wide?.latencyP99Ms ?? 0);
    expect(wideWait).toBeGreaterThan(narrowWait);
    // And the flag follows the WAIT, not the target's own latency.
    expect(result.edges["api-wide"]?.setsCallerWait?.p99).toBe(true);
    expect(result.edges["api-narrow"]?.setsCallerWait?.p99).toBe(false);
  });

  it("truncates the wait at the edge's own timeout", () => {
    // The transform, which is the whole reason an edge is worth a number: the
    // same target, waited on through a tight timeout, costs the caller less.
    const withTimeout = designOf(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6 },
        { id: "db", componentId: "nosql-store", replicas: 1 },
      ],
      [edge("client-api", "client", "api"), edge("api-db", "api", "db", { timeoutMs: 5 })],
    );

    const capped = solve(at(withTimeout, 12), components).edges["api-db"]?.callerWaitMs?.p99 ?? 0;
    expect(capped).toBeLessThanOrEqual(5);
    expect(capped).toBeGreaterThan(0);
  });

  it("says nothing at all about an async edge", () => {
    // Absent, not zero. An async edge is outside the caller's budget entirely,
    // and zero would read as instant.
    const design = designOf(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6 },
        { id: "queue", componentId: "nosql-store", replicas: 1 },
      ],
      [edge("client-api", "client", "api"), edge("api-queue", "api", "queue", { mode: "async" })],
    );
    const state = solve(at(design, 4), components).edges["api-queue"];

    expect(state).toBeDefined();
    expect(state?.callerWaitMs).toBeUndefined();
    expect(state?.setsCallerWait).toBeUndefined();
  });

  it("is still pure — same input, same waits", () => {
    const design = branching();
    const once = solve(at(design, 7), components).edges;
    const twice = solve(at(design, 7), components).edges;

    expect(once["api-slow"]?.callerWaitMs).toEqual(twice["api-slow"]?.callerWaitMs);
    expect(once["api-slow"]?.setsCallerWait).toEqual(twice["api-slow"]?.setsCallerWait);
  });
});

/**
 * The per request class timeout rate on `EdgeState.byRequestClass`.
 *
 * Published so an edge can say which HALF of its traffic is losing requests —
 * the asymmetry `forwardedFraction` and `cache.on-write-path` are both built
 * around, and the one an attempt-weighted headline averages away.
 *
 * The property worth fixing is that it reconstructs the headline. The total
 * is `attemptWeightedTimeoutRate` over the same per request class numbers, so if
 * the two ever disagreed it would mean the published figure was not the one
 * the solver actually used.
 */
describe("per request class timeout rate", () => {
  const timingOut = designOf(
    [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 6 },
      { id: "db", componentId: "nosql-store", replicas: 1 },
    ],
    [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3, timeoutMs: 8 })],
  );

  it("re-weights to the edge's headline rate", () => {
    const state = solve(at(timingOut, 10), components).edges["api-db"];
    if (!state?.byRequestClass) throw new Error("expected a per request class breakdown");

    const weighted =
      Object.values(state.byRequestClass).reduce(
        (sum, each) => sum + each.timeoutRate * each.attemptedRps,
        0,
      ) / state.attemptedRps;

    expect(weighted).toBeCloseTo(state.timeoutRate, 9);
  });

  it("is a real rate once a timeout is tight enough to bite", () => {
    const state = solve(at(timingOut, 10), components).edges["api-db"];
    const only = Object.values(state?.byRequestClass ?? {})[0];

    expect(only?.timeoutRate).toBeGreaterThan(0);
  });

  it("is zero on an edge with no timeout at all", () => {
    // No `timeoutMs` means the caller waits forever, which is a configuration
    // rather than a missing value — invariant 6.
    const state = solve(at(branching(), 6), components).edges["api-slow"];

    Object.values(state?.byRequestClass ?? {}).forEach((each) => {
      expect(each.timeoutRate).toBe(0);
    });
  });
});

/**
 * The per request class wait and critical-path flag on `EdgeState.byRequestClass`.
 *
 * Computed by `edgeSegmentLoads` since the walk gained two tracks, then
 * discarded at `worstWaitAt`'s collapse because nothing could read them. A
 * board has room for one number; the edge panel has room for the rest.
 *
 * The asymmetry is the whole reason the vector exists, so the test makes it
 * real rather than asserting on a corpus design where reads and writes happen
 * to wait the same amount: one timeout per request class, and the two diverge.
 */
describe("per request class wait", () => {
  const READ_WRITE: SolveInput["workload"] = {
    rps: 2000,
    requestClasses: [
      { id: "read", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 0.5 } },
      {
        id: "write",
        label: "Writes",
        entryNodeId: "client",
        kind: "write",
        traffic: { share: 0.5 },
      },
    ],
  };

  /** Reads truncate at 8ms, writes at 400 — so the same edge waits two amounts. */
  const splitTimeout = designOf(
    [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 6 },
      { id: "db", componentId: "nosql-store", replicas: 4 },
    ],
    [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", {
        timeoutMs: { byRequestClass: { read: 8, write: 400 } },
      }),
    ],
  );

  const solved = () =>
    solve(
      { design: splitTimeout, workload: READ_WRITE, registryVersion: "test", trafficFactor: 1 },
      components,
    ).edges["api-db"];

  it("says what each request class waits, where the headline says one thing", () => {
    const state = solved();
    const read = state?.byRequestClass?.read;
    const write = state?.byRequestClass?.write;

    // The store answers in 18ms — its own p99, with no congestion on top,
    // because a 36-way store at this load does not queue — so the 8ms timeout
    // truncates reads and the 400ms one leaves writes alone. One edge, two
    // waits, and the headline above can only report one of them.
    expect(read?.waitMs?.p99 ?? 0).toBeCloseTo(8, 9);
    expect(write?.waitMs?.p99 ?? 0).toBeCloseTo(18, 9);
  });

  it("keeps the headline as the worst request class's, not an average of them", () => {
    const state = solved();
    const perRequestClass = Object.values(state?.byRequestClass ?? {}).flatMap((each) =>
      each.waitMs ? [each.waitMs.p99] : [],
    );

    expect(state?.callerWaitMs?.p99).toBe(Math.max(...perRequestClass));
  });

  it("is absent on an unawaited async edge, exactly as the headline is", () => {
    // Outside the caller's budget entirely, so there is no wait rather than a
    // wait of zero — the same reasoning `EdgeState.callerWaitMs` gives.
    const fireAndForget = designOf(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6 },
        { id: "q", componentId: "queue", replicas: 2 },
      ],
      [edge("client-api", "client", "api"), edge("api-q", "api", "q", { mode: "async" })],
    );
    const state = solve(at(fireAndForget, 1), components).edges["api-q"];

    expect(state?.callerWaitMs).toBeUndefined();
    Object.values(state?.byRequestClass ?? {}).forEach((each) => {
      expect(each.waitMs).toBeUndefined();
      expect(each.setsCallerWait).toBeUndefined();
    });
  });

  it("marks the critical path per request class, so a sibling can win for one only", () => {
    /*
     * Two children of one caller, and a timeout that reverses which is slower
     * depending on the request class: `slow` is capped at 30ms for writes, so for
     * writes the otherwise-quicker `fast` sets the wait instead.
     */
    const reversing = designOf(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 8 },
        { id: "slow", componentId: "sql-store", replicas: 4 },
        { id: "fast", componentId: "cache", replicas: 4 },
      ],
      [
        edge("client-api", "client", "api"),
        edge("api-slow", "api", "slow", { timeoutMs: { byRequestClass: { write: 3 } } }),
        edge("api-fast", "api", "fast"),
      ],
    );
    const solution = solve(
      { design: reversing, workload: READ_WRITE, registryVersion: "test", trafficFactor: 1 },
      components,
    );

    const slow = solution.edges["api-slow"]?.byRequestClass;
    const fast = solution.edges["api-fast"]?.byRequestClass;

    // Reads: the store is slower and sets the wait.
    expect(slow?.read?.setsCallerWait?.p99).toBe(true);
    expect(fast?.read?.setsCallerWait?.p99).toBe(false);

    // Writes: the 3ms timeout puts the store under the cache, and the flag
    // follows — which the headline alone could never have said, because it
    // reports one request class's answer for the whole edge.
    expect(slow?.write?.setsCallerWait?.p99).toBe(false);
    expect(fast?.write?.setsCallerWait?.p99).toBe(true);
  });
});
