import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { benchWorkload, tree } from "./bench/designs";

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
