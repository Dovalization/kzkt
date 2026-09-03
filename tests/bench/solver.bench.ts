import { canonicalDesignForm } from "kzkt/design/canonical-form";
import { loadComponentRegistry, loadRuleRegistry } from "kzkt/registry/loader";
import { ruleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { bench, describe } from "vitest";

import { benchWorkload, tree } from "./designs";

/**
 * Everything the board recomputes when the traffic slider moves.
 *
 * `solution` changes on every pointer frame, and three things are memoised on
 * it: the solve itself, `collectFindings` in `findings-provider`, and — through
 * the solve cache key — `canonicalDesignForm`. Timing them together is what
 * says whether a frame is affordable; timing the solve alone is what let this
 * project quote a per-frame cost that left two thirds of the path out.
 *
 * Reported rather than asserted. These numbers are machine-dependent, so the
 * guard against a regression is `tests/solver-scaling.test.ts`, which asserts a
 * SHAPE instead.
 */
const components = loadComponentRegistry();
const rules = loadRuleRegistry();

for (const size of [50, 250]) {
  const design = tree(size);
  const input = { design, workload: benchWorkload, registryVersion: "bench", trafficFactor: 1 };
  const solution = solve(input, { components });
  const context = ruleContext(design, solution, components, benchWorkload);

  describe(`${design.nodes.length.toString()} nodes`, () => {
    bench("solve", () => {
      solve(input, { components });
    });

    bench("collectFindings", () => {
      collectFindings(rules, context);
    });

    bench("canonicalDesignForm", () => {
      canonicalDesignForm(design);
    });
  });
}
