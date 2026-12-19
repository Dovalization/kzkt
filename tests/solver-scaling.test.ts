import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { benchWorkload, retriedTree, tree } from "./bench/designs";

import type { Design } from "kzkt/design/design";

/**
 * That the solver stays roughly linear in the size of the design.
 *
 * **A shape rather than a duration**, and the distinction is the whole reason
 * this is a test where `tests/bench/solver.bench.ts` is a benchmark. Absolute
 * milliseconds depend on the machine, on what else it is doing, and on whether
 * CI gave us a cold core — a number like that fails a pull request for reasons
 * that have nothing to do with the pull request. A ratio between two sizes
 * measured back to back on the same machine cancels almost all of it.
 *
 * What it is here to catch is one thing: somebody making the walk quadratic.
 * The fixed point visits every node every round, so an accidental inner loop
 * over all nodes — a lookup that became a scan, a `find` where a `Map` was —
 * turns 5x the nodes into 25x the work and nothing else would notice until a
 * board got slow.
 *
 * Measured 2026-09-03: 51 nodes 2.82ms, 251 nodes 13.72ms — a 4.87x cost for a
 * 4.92x design, which is linear to within the noise. The bound below is set at
 * 12x rather than near 5x because it is guarding against 24x, and a tight bound
 * on a timing test is how a suite starts flaking.
 */
const components = buildComponentRegistry();

const costOf = (nodeCount: number): number => {
  const design = tree(nodeCount);
  const run = (factor: number) =>
    solve(
      { design, workload: benchWorkload, registryVersion: "scaling", trafficFactor: factor },
      { components },
    );

  // Warm the JIT on this shape before timing it: a cold first solve can be an
  // order of magnitude slower and would land entirely in the smaller sample.
  Array.from({ length: 8 }, (_, index) => run(1 + index / 1000));

  const iterations = 12;
  const started = performance.now();
  Array.from({ length: iterations }, (_, index) => run(1 + index / 10000));

  return (performance.now() - started) / iterations;
};

describe("the solver's cost against the size of the design", () => {
  it("grows about linearly, not quadratically", () => {
    const small = costOf(50);
    const large = costOf(250);

    // Both sizes are timed in one process on one machine, so the ratio is the
    // measurement and neither absolute figure is.
    const growth = large / small;

    expect(growth, `250 nodes cost ${growth.toFixed(1)}x what 50 did`).toBeLessThan(12);
  });

  it("still answers the same thing at both sizes", () => {
    // A scaling test that stopped solving correctly would still pass the ratio
    // above, so this fixes that the work is real work.
    const solved = solve(
      { design: tree(250), workload: benchWorkload, registryVersion: "scaling", trafficFactor: 1 },
      { components },
    );

    expect(Object.keys(solved.nodes)).toHaveLength(251);
    expect(solved.system.totalRps).toBeGreaterThan(0);
    expect(Number.isFinite(solved.system.p99)).toBe(true);
  });
});

const solveAt = (design: Design, trafficFactor: number) =>
  solve(
    { design, workload: benchWorkload, registryVersion: "scaling", trafficFactor },
    { components },
  );

/** The faster of `runs` timed solves, after one to warm the JIT. */
const fastestSolveMs = (design: Design, trafficFactor: number, runs: number) => {
  solveAt(design, trafficFactor);
  return Math.min(
    ...Array.from({ length: runs }, () => {
      const started = performance.now();
      solveAt(design, trafficFactor);
      return performance.now() - started;
    }),
  );
};

/**
 * That a retried design does not grow dearer to solve without anybody noticing.
 *
 * Phase 56's closed network made a retried solve of 251 nodes take 14 rounds where it took 5, and
 * each round cost about twice as much. A headroom ladder on it went from 1.08 s to 7.8 s on one
 * thread, and nothing failed, because the bench reports and asserts nothing.
 * `docs/evidence/scope-solver-speed.md` has the measurements.
 *
 * The round count is pure, so its bound is exact. The ratio guards the cost of a round, against
 * the plain tree of the same size timed in the same process. Measured 2026-12-19 in this test: 14.3,
 * the same in five runs. The bound leaves room for noise and fails on a round that costs 40% more.
 */
describe("the cost of a retried design", () => {
  const retried = retriedTree(251);

  it("settles in at most 14 rounds", () => {
    const rounds = [2, 16].map((trafficFactor) => solveAt(retried, trafficFactor).iterations);

    expect(
      rounds.every((count) => count <= 14),
      `rounds at 2x and 16x: ${rounds.join(", ")}`,
    ).toBe(true);
  });

  it("costs less than 20 times the plain tree of the same size", () => {
    const plainMs = fastestSolveMs(tree(251), 2, 5);
    const retriedMs = fastestSolveMs(retried, 2, 2);
    const ratio = retriedMs / plainMs;

    expect(ratio, `the retried tree cost ${ratio.toFixed(1)}x the plain tree`).toBeLessThan(20);
  }, 30_000);
});
