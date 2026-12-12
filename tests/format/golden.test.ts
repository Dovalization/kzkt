import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { MAXIMAL, MAXIMAL_WORKLOAD } from "./maximal";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Every design in the corpus, written out and committed.
 *
 * The point is not that these files are correct — the round-trip and shape
 * suites are what argue for that. The point is that **a change to the format is
 * a visible diff in review** rather than a silent re-encoding of every design in
 * every repository that has one. A quoting rule that shifts, a key that moves, a
 * number that formats differently: each of them shows up here as a diff on a
 * file somebody has to look at, which is the only defence a public API has
 * against being changed by accident.
 *
 * They also pin byte-stability across machines, which is the half of
 * FORMAT §4.4 and §4.5 that a single-process round trip cannot see: a
 * locale-sensitive sort or a different number formatter agrees with itself
 * perfectly and disagrees with the file committed here.
 *
 * **To regenerate**, after a DELIBERATE format change:
 *
 * ```
 * UPDATE_GOLDEN=1 pnpm vitest run --project node tests/format/golden.test.ts
 * ```
 *
 * and then read the diff. Generation and comparison are the same code on
 * purpose — a separate script is a second implementation of the thing under
 * test, and it drifts.
 */

const GOLDEN = join(import.meta.dirname, "golden");

const UPDATING = process.env["UPDATE_GOLDEN"] === "1";

interface GoldenDesign {
  name: string;
  design: Design;
  workload: WorkloadInput;
}

const cases = (): GoldenDesign[] => [
  ...[...buildScenarioRegistry().values()].map((scenario) => ({
    name: scenario.id,
    design: buildScenarioStarterDesign(scenario),
    workload: scenario.workload,
  })),
  // Not from the registry, and the most valuable file here: it is the only one
  // that states every optional field, so it is the only one whose diff would
  // show a change to `circuitBreaker`, `provenance` or a `byRequestClass` value.
  { name: "maximal", design: MAXIMAL, workload: MAXIMAL_WORKLOAD },
];

/**
 * Compares, or writes and then compares. Never silently accepts: a run under
 * `UPDATE_GOLDEN` that wrote nothing new must still pass for the right reason.
 */
const committed = (name: string, produced: string): string => {
  const path = join(GOLDEN, `${name}.design.yaml`);

  if (UPDATING) {
    mkdirSync(GOLDEN, { recursive: true });
    writeFileSync(path, produced, "utf8");
  }

  return readFileSync(path, "utf8");
};

describe("the golden corpus", () => {
  cases().forEach(({ name, design, workload }) => {
    it(`writes ${name} exactly as committed`, () => {
      const produced = toDesignText(toDesignDocument(design, workload));
      expect(produced).toBe(committed(name, produced));
    });

    it(`writes ${name} with a design that has no layout stating none`, () => {
      // The claim invariant 5 makes, proved against the corpus rather than
      // asserted: a design with no layout has no `layout:` key, and is complete
      // without one — which is the same statement the missing sidecar made.
      const text = toDesignText(toDesignDocument(design, workload));
      expect(text.includes("\nlayout:")).toBe(design.layout !== undefined);
    });
  });

  it("covers every scenario the registry ships", () => {
    // A golden corpus that quietly stopped covering a scenario is a corpus that
    // reports agreement it never checked.
    const scenarios = [...buildScenarioRegistry().keys()];
    expect(scenarios.length).toBeGreaterThan(0);
    expect(cases().map((each) => each.name)).toEqual([...scenarios, "maximal"]);
  });
});
