import {
  toDesignDocument,
  toLayoutDocument,
  toWorkloadDocument,
} from "kzkt/design/format/document";
import { toDesignText, toLayoutText, toWorkloadText } from "kzkt/design/format/text";
import { createScenarioSeedDesign } from "kzkt/design/new-design";
import { loadScenarioRegistry } from "kzkt/registry/loader";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { MAXIMAL, MAXIMAL_WORKLOAD } from "./maximal";

import type { Design } from "kzkt/design/design";
import type { WorkloadSpec } from "kzkt/simulation/workload";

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
 * `docs/FORMAT.md` §4.4 and §4.5 that a single-process round trip cannot see: a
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
  workload: WorkloadSpec;
}

const cases = (): GoldenDesign[] => [
  ...[...loadScenarioRegistry().values()].map((scenario) => ({
    name: scenario.id,
    design: createScenarioSeedDesign(scenario),
    workload: scenario.workload,
  })),
  // Not from the registry, and the most valuable file here: it is the only one
  // that states every optional field, so it is the only one whose diff would
  // show a change to `circuitBreaker`, `provenance` or a `bySegment` value.
  { name: "maximal", design: MAXIMAL, workload: MAXIMAL_WORKLOAD },
];

/**
 * Compares, or writes and then compares. Never silently accepts: a run under
 * `UPDATE_GOLDEN` that wrote nothing new must still pass for the right reason.
 */
const committed = (directory: string, file: string, produced: string): string => {
  const path = join(GOLDEN, directory, file);

  if (UPDATING) {
    mkdirSync(join(GOLDEN, directory), { recursive: true });
    writeFileSync(path, produced, "utf8");
  }

  return readFileSync(path, "utf8");
};

describe("the golden corpus", () => {
  cases().forEach(({ name, design, workload }) => {
    it(`writes ${name}/design.yaml exactly as committed`, () => {
      const produced = toDesignText(toDesignDocument(design));
      expect(produced).toBe(committed(name, "design.yaml", produced));
    });

    it(`writes ${name}/workload.yaml exactly as committed`, () => {
      const produced = toWorkloadText(toWorkloadDocument(workload));
      expect(produced).toBe(committed(name, "workload.yaml", produced));
    });

    it(`writes ${name}/layout.yaml only when there is a layout to write`, () => {
      const layout = toLayoutDocument(design);
      const path = join(GOLDEN, name, "layout.yaml");

      if (layout === undefined) {
        // The claim §1 makes about the sidecar, proved against the corpus
        // rather than asserted: a design with no layout has no file, and is
        // complete without one.
        expect(existsSync(path), `${name} has no layout, so it should have no file`).toBe(false);
        return;
      }

      const produced = toLayoutText(layout);
      expect(produced).toBe(committed(name, "layout.yaml", produced));
    });
  });

  it("covers every scenario the registry ships", () => {
    // A golden corpus that quietly stopped covering a scenario is a corpus that
    // reports agreement it never checked.
    const scenarios = [...loadScenarioRegistry().keys()];
    expect(scenarios.length).toBeGreaterThan(0);
    expect(cases().map((each) => each.name)).toEqual([...scenarios, "maximal"]);
  });
});
