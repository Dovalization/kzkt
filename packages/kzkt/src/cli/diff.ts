import { canonicalDesignForm } from "kzkt/design/canonical-form";
import { compareSolves } from "kzkt/simulation/solve-diff";

import { solveSource } from "./check";

import type { CheckOptions, DesignSource } from "./check";
import type { SolveComparison } from "kzkt/simulation/solve-diff";

/**
 * What a change did to the designs in a repository. No I/O — the caller hands
 * in both sides, already read.
 *
 * **The claim the whole open-source decision rests on lives here**, and it is
 * one sentence: no adjacent tool can say what a change does to a system without
 * building a solver. `kzkt check` says what is wrong with a design; this says
 * what a pull request DID to one, which is the thing a reviewer cannot work out
 * by reading a diff. `docs/MILESTONE-40.md`
 *
 * Its own command rather than a flag on `check`, and the reason is the shape CI
 * already has. `check`'s exit code is its interface and means "your design is
 * wrong"; a comparison has no verdict and can never block. More concretely: a
 * pull request from a FORK gets a read-only token, so the step that posts a
 * comment has to be skippable while the step that gates must not be — and one
 * command cannot be half-skipped.
 */

/**
 * A design and a change to it are two different questions, and the answer is
 * three states rather than two.
 *
 * `canonicalDesignForm` says whether the DOCUMENT changed; `compareSolves` says
 * whether the NUMBERS did. Those were nearly the same question until Phase 44
 * gave a node a name and Phase 45 gave an edge one and a `routes` sidecar:
 *
 * | Fields                                   | form differs | numbers move |
 * | ---------------------------------------- | ------------ | ------------ |
 * | `layout`, `routes`                       | no           | no           |
 * | `label`, text params (invariant 10)      | yes          | no           |
 * | `replicas`, `fanout`, `retry`, `timeout` | yes          | yes          |
 *
 * The middle row is why `quiet` exists. Reporting `p99 +0.00ms` on a rename is
 * noise dressed as a finding; saying "nothing changed" about a pull request
 * that visibly edited a design file is a bot contradicting the diff above it.
 * Both are only avoidable by carrying the two answers rather than deriving one
 * from the other.
 */
export type DesignComparison =
  /** Not in the base at all. Every number is new, so there is nothing to subtract. */
  | { kind: "added"; path: string }
  /** In the base and gone from the head. */
  | { kind: "removed"; path: string }
  /** Identical canonical form — `layout` and `routes` are outside it, so a re-aimed edge lands here. */
  | { kind: "unchanged"; path: string }
  /** The document changed and moved nothing a solver can see. */
  | { kind: "quiet"; path: string }
  | {
      kind: "moved";
      path: string;
      comparison: SolveComparison;
      /**
       * Whether the traffic changed too, which makes the difference honestly
       * attributable to NEITHER half.
       *
       * `compareSolves` pins the workload as an input — invariant 4 — so
       * subtracting two solves run at different rps says something true about
       * two systems and nothing about the edit. The canvas has the same problem
       * and answers it by pinning what is on the board; a CLI has no board, so
       * it says so out loud instead.
       */
      workloadChanged: boolean;
    }
  /** One side would not parse or does not hold together. A comparison needs both. */
  | { kind: "unreadable"; path: string; reason: string };

export interface DiffResult {
  designs: readonly DesignComparison[];
  /** Set when the base has no designs at all, which is a sentence rather than an empty report. */
  emptyBase: boolean;
}

/** The workload as `compareSolves` treats it: an input, compared as declared. */
const sameWorkload = (before: unknown, after: unknown): boolean =>
  JSON.stringify(before) === JSON.stringify(after);

/**
 * Every design on either side, paired by the path it sits at.
 *
 * By path rather than by anything inside the file, because a rename is a
 * removal and an addition to every other tool a reviewer is looking at, and a
 * comparison that silently followed one would disagree with the diff beside it.
 */
export const diffDesigns = (
  base: readonly DesignSource[],
  head: readonly DesignSource[],
  options: CheckOptions,
): DiffResult => {
  const baseByPath = new Map(base.map((source) => [source.design.designPath, source]));
  const headByPath = new Map(head.map((source) => [source.design.designPath, source]));

  const removed = base
    .filter((source) => !headByPath.has(source.design.designPath))
    .map((source): DesignComparison => ({ kind: "removed", path: source.design.designPath }));

  const compared = head.map((source): DesignComparison => {
    const path = source.design.designPath;
    const before = baseByPath.get(path);
    if (before === undefined) return { kind: "added", path };

    const after = solveSource(source, options);
    const previous = solveSource(before, options);

    if (after.kind !== "solved") return { kind: "unreadable", path, reason: after.reason };
    if (previous.kind !== "solved") {
      return { kind: "unreadable", path, reason: previous.reason };
    }

    if (canonicalDesignForm(previous.design) === canonicalDesignForm(after.design)) {
      return { kind: "unchanged", path };
    }

    const comparison = compareSolves(previous.solution, after.solution);
    return isQuiet(comparison)
      ? { kind: "quiet", path }
      : {
          kind: "moved",
          path,
          comparison,
          workloadChanged: !sameWorkload(previous.workload, after.workload),
        };
  });

  return { designs: [...compared, ...removed], emptyBase: base.length === 0 };
};

/**
 * Whether a comparison moved nothing worth printing.
 *
 * Exact zero rather than a tolerance, because `solve()` is pure — invariant 1,
 * same input, same output — so two runs of an unchanged system give bit-identical
 * numbers rather than nearly-identical ones. A tolerance here would be inventing
 * a threshold nobody could justify, and it would eventually swallow a real
 * change that happened to be small.
 */
const isQuiet = (comparison: SolveComparison): boolean =>
  comparison.p99Ms === 0 &&
  comparison.errorRate === 0 &&
  comparison.availability === 0 &&
  comparison.totalRps === 0 &&
  comparison.appeared.length === 0 &&
  comparison.disappeared.length === 0 &&
  comparison.affected.length === 0;
