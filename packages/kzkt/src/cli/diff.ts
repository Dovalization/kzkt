import { toCanonicalDesignForm, toCanonicalJson } from "kzkt/design/canonical-form";
import { formatPath, tryParseDesignText } from "kzkt/design/format/text";
import { listFigureMoves } from "kzkt/simulation/figure-moves";
import { compareSolves } from "kzkt/simulation/solve-diff";

import { readSource, solveSource } from "./check";
import { listIgnoreChanges } from "./diff-ignores";
import { buildNodeNames } from "./solve-report";

import type { CheckOptions, DesignSource, SolvedSource } from "./check";
import type { UnreadDesign } from "./unread-design";
import type { FileSlip } from "kzkt/design/format/slips";
import type { NodeStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { FigureMove } from "kzkt/simulation/figure-moves";
import type { SolveComparison } from "kzkt/simulation/solve-diff";
import type { WorkloadInput } from "kzkt/simulation/workload";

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

/** What differs between the two files of a design. */
export interface ChangedParts {
  design: boolean;
  /** The rate and the request classes as the solve reads them. */
  workload: boolean;
  /** The named workload profiles. `diff` solves none of them. */
  profiles: boolean;
}

export type DesignComparison =
  /** Not in the base at all. Every number is new, so there is nothing to subtract. */
  | { kind: "added"; path: string; ignores: string[] }
  /** In the base and gone from the head. */
  | { kind: "removed"; path: string }
  /**
   * The same design and the same workload. `layout` and `routes` are outside the canonical form of a
   * design, so a moved card or a re-pinned edge lands here.
   */
  | { kind: "unchanged"; path: string }
  /** Only the named profiles of the workload differ, and `diff` solves none of them. */
  | { kind: "profiles-only"; path: string }
  /** The document changed and moved nothing that the comparison reads. A cost can still differ. */
  | { kind: "quiet"; path: string; board: BoardChange; changed: ChangedParts; ignores: string[] }
  | {
      kind: "moved";
      path: string;
      comparison: SolveComparison;
      board: BoardChange;
      /**
       * Where the workload changed with the design, the difference is honestly
       * attributable to NEITHER: `compareSolves` pins the workload as an input —
       * invariant 4 — so two solves at different rps say something about two
       * systems and nothing about the edit.
       */
      changed: ChangedParts;
      /** What the change switches off or on again, one line for each entry. */
      ignores: string[];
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
  /** Files of the head that look like designs and are not read, so they are not "removed". */
  unread: readonly UnreadDesign[];
  /** The same of the base, for a design that the head reads. It shows as added. */
  unreadInBase: readonly UnreadDesign[];
}

/** What a solve reads of a workload. A label, a colour or a source moves no figure. */
const toSolvedWorkload = ({ rps, requestClasses }: WorkloadInput) => ({
  rps,
  requestClasses: requestClasses.map(({ id, entryNodeId, traffic, kind }) => ({
    id,
    entryNodeId,
    traffic,
    kind: kind ?? "read",
  })),
});

const listChangedParts = (before: Solved, after: Solved): ChangedParts => ({
  design: toCanonicalDesignForm(before.design) !== toCanonicalDesignForm(after.design),
  workload:
    toCanonicalJson(toSolvedWorkload(before.workload)) !==
    toCanonicalJson(toSolvedWorkload(after.workload)),
  profiles:
    toCanonicalJson(before.workload.profiles ?? []) !==
    toCanonicalJson(after.workload.profiles ?? []),
});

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

/** What a design that the base does not have switches off, so that its list is seen. */
const listIgnoresOfNewDesign = (source: DesignSource, options: CheckOptions): string[] => {
  const read = readSource(source, options.components);
  if (read.kind !== "read") return [];
  const nodeNames = buildNodeNames(read.design, options.components);
  const { ignore: _ignored, ...bare } = read.design;
  return listIgnoreChanges({ design: bare, nodeNames }, { design: read.design, nodeNames });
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
  unread: readonly UnreadDesign[] = [],
  unreadOfBase: readonly UnreadDesign[] = [],
): DiffResult => {
  const baseByPath = new Map(base.map((source) => [source.design.designPath, source]));
  const headByPath = new Map(head.map((source) => [source.design.designPath, source]));

  const unreadPaths = new Set(unread.map(({ path }) => path));
  const removed = base
    .filter(
      ({ design }) => !headByPath.has(design.designPath) && !unreadPaths.has(design.designPath),
    )
    .map((source): DesignComparison => ({ kind: "removed", path: source.design.designPath }));

  const compared = head.map((source): DesignComparison => {
    const path = source.design.designPath;
    const before = baseByPath.get(path);
    if (before === undefined) {
      return { kind: "added", path, ignores: listIgnoresOfNewDesign(source, options) };
    }

    const after = solveSource(source, options);
    const previous = solveSource(before, options);

    if (after.kind !== "solved") return { kind: "unreadable", path, reason: after.reason };
    if (previous.kind !== "solved") {
      return { kind: "unreadable", path, reason: previous.reason };
    }

    const changed = listChangedParts(previous, after);
    if (!changed.design && toCanonicalJson(previous.workload) === toCanonicalJson(after.workload)) {
      return { kind: "unchanged", path };
    }
    const isProfilesOnly = !changed.design && !changed.workload && changed.profiles;
    if (isProfilesOnly) return { kind: "profiles-only", path };

    const comparison = compareSolves(previous.solution, after.solution);
    const board = toBoardChange(previous, after, comparison, options.components);
    const toSide = ({ design }: Solved) => ({
      design,
      nodeNames: buildNodeNames(design, options.components),
    });
    const ignores = listIgnoreChanges(toSide(previous), toSide(after));
    return isQuiet(comparison)
      ? { kind: "quiet", path, board, changed, ignores }
      : { kind: "moved", path, comparison, board, changed, ignores };
  });

  const slipsByFile = head
    .filter(
      ({ design, designText }) => baseByPath.get(design.designPath)?.designText !== designText,
    )
    .map(readSlips)
    .filter(({ slips }) => slips.length > 0);

  const designs = [...compared, ...removed];
  const unreadInBase = unreadOfBase.filter(({ path }) => headByPath.has(path));
  return { designs, slipsByFile, emptyBase: base.length === 0, unread, unreadInBase };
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
