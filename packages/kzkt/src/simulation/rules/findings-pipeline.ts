import { attachFailingNodes } from "./failing-nodes";
import { isEmpty, matchSubjects } from "./matcher";

import type { RuleContext } from "./context";
import type { Edge, IgnoreEntry } from "kzkt/design/design";
import type { Rule, Severity } from "kzkt/registry/rule";
import type { Finding, FindingSubject } from "kzkt/simulation/output";

/**
 * Rules in, findings out — then both lists ranked as one.
 *
 * The solver's findings and the registry's are different claims: one is a fact
 * about an iteration, the other is a claim about a design. They share a shape
 * and a surface, so they share a comparator, but they are produced by separate
 * mechanisms and `SolveResult.findings` stays solver-only.
 */

/**
 * The order a collapsed surface depends on. It has to be total and it has to be
 * free of anything ambient — no clock, no locale-sensitive comparison — for the
 * same reason `solve()` is pure: identical inputs, identical output, every time.
 */
const SEVERITY_RANK: Record<Severity, number> = { error: 2, warn: 1, info: 0 };

/**
 * One finding per rule, with every subject it matched listed on it.
 *
 * Not one finding per subject: a collapsed row saying "3 nodes" beats the same
 * sentence printed three times, which is the difference between a surface that
 * ranks and one that nags.
 *
 * A rule that matches nothing produces nothing. There is no "passed" finding —
 * an advisory surface listing what is fine is a surface nobody reads.
 */
export const evaluateRules = (rules: readonly Rule[], context: RuleContext): Finding[] =>
  rules.flatMap((rule) => {
    const subjects = matchSubjects(rule.match, context);
    if (isEmpty(subjects)) return [];

    const named: FindingSubject[] = [
      ...[...subjects.nodes].map((id) => ({ kind: "node" as const, id })),
      ...[...subjects.edges].map((id) => ({ kind: "edge" as const, id })),
    ];

    return [
      {
        ruleId: rule.id,
        severity: rule.severity,
        subjects: named,
        title: rule.title,
        message: rule.message,
        meaning: rule.meaning,
        howToFix: rule.howToFix,
      },
    ];
  });

/** A finding of the solver says that the figures have no end value, so it counts everywhere. */
const isSolverFindingId = (ruleId: string): boolean => ruleId.startsWith("solve.");

const toSubjectKey = ({ kind, id }: FindingSubject): string => `${kind}:${id}`;

/** Whether an entry switches the rule of a finding off at this place. */
const isOffAt = (finding: Finding, placeId: string, off: readonly IgnoreEntry[]): boolean =>
  off.some(({ rule, at }) => rule === finding.ruleId && (at === undefined || at === placeId));

/**
 * The places that a finding speaks for: its subjects, and the node that each of its edges calls. A
 * switched-off place covers only itself, so that nothing else is hidden with it.
 */
const listCoveredKeys = (
  finding: Finding,
  calledByEdge: ReadonlyMap<string, string>,
  off: readonly IgnoreEntry[],
): string[] =>
  finding.subjects.flatMap((subject) => {
    const isCalling = subject.kind === "edge" && !isOffAt(finding, subject.id, off);
    const called = isCalling ? calledByEdge.get(subject.id) : undefined;
    const key = toSubjectKey(subject);
    return called === undefined ? [key] : [key, toSubjectKey({ kind: "node", id: called })];
  });

/**
 * A rule yields, on a node or an edge, to a rule of its `supersededBy` that is about the same one.
 * To the solver it yields everywhere. What fired counts, also where it yielded in its turn.
 */
const findReportedFindings = (
  findings: readonly Finding[],
  rules: readonly Rule[],
  edges: readonly Edge[],
  off: readonly IgnoreEntry[],
): Finding[] => {
  const calledByEdge = new Map(edges.map((edge) => [edge.id, edge.to.nodeId]));
  const yieldsTo = new Map(rules.map((rule) => [rule.id, new Set(rule.supersededBy)]));

  return findings.flatMap((finding) => {
    const superseders = findings.filter((other) => yieldsTo.get(finding.ruleId)?.has(other.ruleId));
    if (superseders.length === 0) return [finding];
    const isEverywhere = superseders.some(
      (other) =>
        isSolverFindingId(other.ruleId) &&
        !off.some(({ rule, at }) => rule === other.ruleId && at === undefined),
    );
    if (isEverywhere) return [];

    const covered = new Set(
      superseders.flatMap((other) => listCoveredKeys(other, calledByEdge, off)),
    );
    const subjects = finding.subjects.filter((subject) => !covered.has(toSubjectKey(subject)));
    if (subjects.length === finding.subjects.length) return [finding];
    return subjects.length === 0 ? [] : [{ ...finding, subjects }];
  });
};

/**
 * Severity first, then how much of the design a finding implicates, then the
 * rule id so the order is total rather than merely mostly-decided.
 *
 * Subject count as the second key is a claim worth stating: between two errors,
 * the one naming four nodes is more likely to be the structural problem and the
 * one naming a single edge more likely to be a detail of it. It is a heuristic,
 * not a truth, and it is the only ranking signal available that is not severity.
 */
const compareByRank = (left: Finding, right: Finding): number =>
  SEVERITY_RANK[right.severity] - SEVERITY_RANK[left.severity] ||
  right.subjects.length - left.subjects.length ||
  (left.ruleId < right.ruleId ? -1 : left.ruleId > right.ruleId ? 1 : 0);

/**
 * Everything the surface shows, in the order it shows it.
 *
 * `compareByRank` is total, so the merge order below cannot leak into the result — the
 * two lists could be concatenated either way round and this would return the
 * same sequence. Sorting in place is safe because `findReportedFindings` already
 * returned a fresh array; `toSorted` would say so more plainly but is ES2023,
 * and this project's lib is ES2022 on purpose.
 */
export const collectFindings = (rules: readonly Rule[], context: RuleContext): Finding[] =>
  collectSplitFindings(rules, context, []).findings;

/** The part of a finding that `ignore` switches off, and the part that counts. */
export const splitFinding = (
  finding: Finding,
  entries: readonly IgnoreEntry[],
): { counted: Finding | undefined; ignored: Finding | undefined } => {
  const ofRule = entries.filter((entry) => entry.rule === finding.ruleId);
  if (ofRule.some(({ at }) => at === undefined)) return { counted: undefined, ignored: finding };

  const places = new Set(ofRule.map(({ at }) => at));
  const ignored = finding.subjects.filter(({ id }) => places.has(id));
  if (ignored.length === 0) return { counted: finding, ignored: undefined };

  const counted = finding.subjects.filter(({ id }) => !places.has(id));
  return {
    counted: counted.length === 0 ? undefined : { ...finding, subjects: counted },
    ignored: { ...finding, subjects: ignored },
  };
};

export interface SplitFindings {
  findings: Finding[];
  ignored: Finding[];
}

/**
 * The findings with those that `ignore` names apart. The split is after a sharper rule took its
 * places, so the general one does not come back, and before the failing nodes are placed, so that a
 * node goes with its own cause.
 */
export const collectSplitFindings = (
  rules: readonly Rule[],
  context: RuleContext,
  ignore: readonly IgnoreEntry[],
  /** What is switched off and stays in the findings, as the config file's rules do in a report. */
  offElsewhere: readonly IgnoreEntry[] = [],
): SplitFindings => {
  const reported = findReportedFindings(
    [...context.solution.findings, ...evaluateRules(rules, context)],
    rules,
    context.design.edges,
    [...ignore, ...offElsewhere],
  );
  const parts = reported.map((finding) => splitFinding(finding, ignore));
  const counted = parts.flatMap((part) => part.counted ?? []).sort(compareByRank);
  const ignored = parts.flatMap((part) => part.ignored ?? []).sort(compareByRank);

  const placed = attachFailingNodes(
    [...counted, ...ignored],
    context.design,
    context.solution,
    rules,
  );
  return { findings: placed.slice(0, counted.length), ignored: placed.slice(counted.length) };
};

/**
 * The one finding to show on each subject, for a surface with room for one mark.
 *
 * Takes what `collectFindings` returned, in the order it returned it — "worst"
 * is defined as "first", not recomputed. That is the whole reason this lives
 * beside `compareByRank` rather than in a renderer: a mark on the board and the panel's
 * top row disagreeing about which finding matters most would be two rankings,
 * and the second one would be the one nobody knew existed.
 */
export const buildWorstFindingBySubject = (
  ranked: readonly Finding[],
  kind: FindingSubject["kind"],
): ReadonlyMap<string, Finding> =>
  ranked.reduce<Map<string, Finding>>((worst, finding) => {
    finding.subjects.forEach((subject) => {
      if (subject.kind !== kind || worst.has(subject.id)) return;
      worst.set(subject.id, finding);
    });
    return worst;
  }, new Map());

/** What changed between two lists of findings — `compareSolves`'s counterpart
 *  for the claims a ruleset makes rather than the numbers the solver does. */
export interface FindingsComparison {
  cleared: readonly Finding[];
  appeared: readonly Finding[];
}

/**
 * By `ruleId` rather than by subject — `evaluateRules`' own shape is one
 * finding per rule, so "did this claim stop/start being true" is the
 * question a fix preview actually asks, not "did the exact same subject set
 * survive." A rule whose subjects shrank from three to one still cleared for
 * the one that dropped out and still holds for the user, correctly, as
 * neither cleared nor newly appeared.
 */
export const compareFindings = (
  before: readonly Finding[],
  after: readonly Finding[],
): FindingsComparison => {
  const afterIds = new Set(after.map((finding) => finding.ruleId));
  const beforeIds = new Set(before.map((finding) => finding.ruleId));

  return {
    cleared: before.filter((finding) => !afterIds.has(finding.ruleId)),
    appeared: after.filter((finding) => !beforeIds.has(finding.ruleId)),
  };
};
