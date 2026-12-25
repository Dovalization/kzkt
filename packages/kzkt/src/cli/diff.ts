import { toCanonicalDesignForm } from "kzkt/design/canonical-form";
import { formatPath, tryParseDesignText } from "kzkt/design/format/text";
import { listFigureMoves } from "kzkt/simulation/figure-moves";
import { compareSolves } from "kzkt/simulation/solve-diff";

import { solveSource } from "./check";
import { buildNodeNames } from "./solve-report";

import type { CheckOptions, DesignSource, SolvedSource } from "./check";
import type { FileSlip } from "kzkt/design/format/slips";
import type { NodeStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { FigureMove } from "kzkt/simulation/figure-moves";
import type { SolveComparison } from "kzkt/simulation/solve-diff";

/**
 * What a change did to the designs in a repository. No I/O — the caller hands
 * in both sides, already read.
 */

/** What a change did in the words of the board: the rows of the table that a comment shows. */
export interface BoardChange {
  /** The figures of the whole design that move at the precision that they print with. */
  figures: readonly FigureMove[];
  /** The nodes whose status changes, by the name that the board gives them. */
  statuses: readonly { name: string; from: NodeStatus; to: NodeStatus }[];
  added: readonly string[];
  removed: readonly string[];
  /** Where the solver does not settle. No figure and no status is an answer there. */
  unsettled: "before" | "after" | "before and after" | undefined;
}

export type DesignComparison =
  /** Not in the base at all. Every number is new, so there is nothing to subtract. */
  | { kind: "added"; path: string }
  /** In the base and gone from the head. */
  | { kind: "removed"; path: string }
  /** Identical canonical form — `layout` and `routes` are outside it, so a re-pinned edge lands here. */
  | { kind: "unchanged"; path: string }
  /** The document changed and moved nothing that the comparison reads. A cost can still differ. */
  | { kind: "quiet"; path: string; board: BoardChange }
  | {
      kind: "moved";
      path: string;
      comparison: SolveComparison;
      board: BoardChange;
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

/** A file that the change touched, and what it says that nothing reads. */
export interface FileSlips {
  path: string;
  slips: readonly { line: number | undefined; slip: FileSlip }[];
}

export interface DiffResult {
  designs: readonly DesignComparison[];
  /** Only of files that the change touched. A comparison does not see a slip, because no solve does. */
  slipsByFile: readonly FileSlips[];
  /** Set when the base has no designs at all, which is a sentence rather than an empty report. */
  emptyBase: boolean;
}

/** The workload as `compareSolves` treats it: an input, compared as declared. */
const isSameWorkload = (before: unknown, after: unknown): boolean =>
  JSON.stringify(before) === JSON.stringify(after);

const readSlips = ({ design, designText }: DesignSource): FileSlips => {
  const parsed = tryParseDesignText(designText);
  if (parsed.kind === "unreadable") return { path: design.designPath, slips: [] };
  const slips = parsed.slips.map((slip) => ({
    line: parsed.positions?.get(formatPath(slip.keyPath))?.line,
    slip,
  }));
  return { path: design.designPath, slips };
};

type Solved = Extract<SolvedSource, { kind: "solved" }>;

/** Which of the two solves did not settle, or nothing where both did. */
const findUnsettled = (before: Solved, after: Solved): BoardChange["unsettled"] => {
  const isSettledBefore = before.solution.status === "converged";
  const isSettledAfter = after.solution.status === "converged";
  if (isSettledBefore) return isSettledAfter ? undefined : "after";
  return isSettledAfter ? "before" : "before and after";
};

const toBoardChange = (
  before: Solved,
  after: Solved,
  comparison: SolveComparison,
  components: ReadonlyMap<string, ComponentDefinition>,
): BoardChange => {
  const beforeNames = buildNodeNames(before.design, components);
  const afterNames = buildNodeNames(after.design, components);
  const unsettled = findUnsettled(before, after);
  const statuses = comparison.affected.flatMap(({ nodeId, status }) =>
    status === undefined ? [] : [{ name: afterNames.get(nodeId) ?? nodeId, ...status }],
  );

  return {
    figures:
      unsettled === undefined ? listFigureMoves(before.solution.system, after.solution.system) : [],
    statuses: unsettled === undefined ? statuses : [],
    added: comparison.appeared.map((nodeId) => afterNames.get(nodeId) ?? nodeId),
    removed: comparison.disappeared.map((nodeId) => beforeNames.get(nodeId) ?? nodeId),
    unsettled,
  };
};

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

    if (toCanonicalDesignForm(previous.design) === toCanonicalDesignForm(after.design)) {
      return { kind: "unchanged", path };
    }

    const comparison = compareSolves(previous.solution, after.solution);
    const board = toBoardChange(previous, after, comparison, options.components);
    return isQuiet(comparison)
      ? { kind: "quiet", path, board }
      : {
          kind: "moved",
          path,
          comparison,
          board,
          workloadChanged: !isSameWorkload(previous.workload, after.workload),
        };
  });

  const slipsByFile = head
    .filter(
      ({ design, designText }) => baseByPath.get(design.designPath)?.designText !== designText,
    )
    .map(readSlips)
    .filter(({ slips }) => slips.length > 0);

  return { designs: [...compared, ...removed], slipsByFile, emptyBase: base.length === 0 };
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
