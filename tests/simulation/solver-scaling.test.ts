import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { benchWorkload, retriedTree, tree } from "../bench/designs";

import type { Design } from "kzkt/design/design";
import type { SolveWork } from "kzkt/simulation/solver";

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

const countWorkAt = (design: Design, trafficFactor: number) => {
  const work: SolveWork = { nodeWalkCount: 0, fitCount: 0, trialCount: 0 };
  const { iterations } = solve(
    { design, workload: benchWorkload, registryVersion: "scaling", trafficFactor },
    { components, work },
  );
  return { ...work, rounds: iterations };
};

describe("the solver's cost against the size of the design", () => {
  it("walks each node a fixed number of times, whatever the size", () => {
    const small = countWorkAt(tree(50), 1);
    const large = countWorkAt(tree(250), 1);
    const growth = large.nodeWalkCount / small.nodeWalkCount;

    expect(growth, `250 nodes took ${growth.toFixed(2)}x the walks of 50`).toBeLessThan(5.5);
  });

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

/**
 * That a retried design does not grow dearer to solve without anybody noticing.
 *
 * Phase 56's closed network made a retried solve of 251 nodes take 14 rounds where it took 5, and
 * each round cost about twice as much. A headroom ladder on it went from 1.08 s to 7.8 s on one
 * thread, and nothing failed, because the bench reports and asserts nothing.
 * `docs/evidence/scope-solver-speed.md` has the measurements.
 *
 * Each bound here is on a count, and a count is pure. A time ratio against the plain tree stood in
 * for the cost of a round until 2026-12-21: it read 14.3 on one machine and 20.09 on a CI runner,
 * against a bound of 20. Measured 2026-12-21 at 2x: 8,250 node walks and 5,185 fits a round. Each
 * bound is 15% above.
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

  it("walks and fits no more a round than it did", () => {
    const { nodeWalkCount, fitCount, rounds } = countWorkAt(retried, 2);
    const walksPerRound = nodeWalkCount / rounds;
    const fitsPerRound = fitCount / rounds;

    expect(walksPerRound, "node walks a round").toBeLessThanOrEqual(9_500);
    expect(fitsPerRound, "fits a round").toBeLessThanOrEqual(6_000);
  });
});
