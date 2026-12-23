import { toCanonicalDesignForm } from "kzkt/design/canonical-form";
import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { bench, describe } from "vitest";

import { benchWorkload, fullPoolTree, layeredWithCycle, retriedTree, tree } from "./designs";

/**
 * Everything the board recomputes when the traffic slider moves.
 *
 * `solution` changes on every pointer frame, and three things are memoised on
 * it: the solve itself, `collectFindings` in `findings-provider`, and — through
 * the solve cache key — `toCanonicalDesignForm`. Timing them together is what
 * says whether a frame is affordable; timing the solve alone is what let this
 * project quote a per-frame cost that left two thirds of the path out.
 *
 * Reported rather than asserted. These numbers are machine-dependent, so the
 * guard against a regression is `tests/simulation/solver-scaling.test.ts`, which asserts a
 * SHAPE instead.
 */

/**
 * A floor on samples, because the tail is the number a frame budget wants and
 * the default gave it away.
 *
 * tinybench runs for a wall-clock budget, so the sample count falls as the case
 * gets more expensive — the first run of this file collected 6,747 samples for
 * `toCanonicalDesignForm` and **36** for the 251-node solve. A `p99` of 36 samples
 * is just the maximum, so exactly the case whose tail matters most was the one
 * reporting a statistic it could not support.
 *
 * 200 because p99 needs at least a hundred observations to be a percentile
 * rather than a max, and a hundred more is cheap: the slowest case here is about
 * 32ms, so the floor costs under seven seconds and only binds where the default
 * was already failing.
 *
 * **Read the tail columns with suspicion even so.** Raising the floor revealed a
 * p99 of 41ms against a 15.6ms mean on the 251-node solve — and the same
 * workload timed in a bare `tsx` process reports 14.06ms mean against an 18.46ms
 * p99, a 1.3x tail rather than 2.7x. Widening the young generation moved neither,
 * so it is not the solver allocating: the spread is this harness, and a major
 * collection landing inside a timed iteration is the likely shape of it.
 *
 * So `mean` and `p75` are what this file is for. A tail worth budgeting against
 * has to be measured somewhere quieter than a vitest worker.
 */
const MIN_SAMPLES = { iterations: 200 } as const;
const components = buildComponentRegistry();
const rules = buildRuleRegistry();

for (const size of [50, 250]) {
  const design = tree(size);
  const input = { design, workload: benchWorkload, registryVersion: "bench", trafficFactor: 1 };
  const retriedInput = { ...input, design: retriedTree(size) };
  const fullPoolInput = { ...input, design: fullPoolTree(size) };
  const solution = solve(input, { components });
  const context = buildRuleContext(design, solution, components, benchWorkload);

  describe(`${design.nodes.length.toString()} nodes`, () => {
    bench(
      "solve",
      () => {
        solve(input, { components });
      },
      MIN_SAMPLES,
    );

    bench(
      "solve, every edge retried",
      () => {
        solve(retriedInput, { components });
      },
      MIN_SAMPLES,
    );

    bench(
      "solve, a full thread pool",
      () => {
        solve(fullPoolInput, { components });
      },
      MIN_SAMPLES,
    );

    bench(
      "collectFindings",
      () => {
        collectFindings(rules, context);
      },
      MIN_SAMPLES,
    );

    bench(
      "toCanonicalDesignForm",
      () => {
        toCanonicalDesignForm(design);
      },
      MIN_SAMPLES,
    );
  });
}

describe("a layered design with a cycle, 2 wide and 8 deep", () => {
  const design = layeredWithCycle(2, 8);
  const input = { design, workload: benchWorkload, registryVersion: "bench", trafficFactor: 1 };

  bench(
    "solve",
    () => {
      solve(input, { components });
    },
    { iterations: 5 },
  );
});
