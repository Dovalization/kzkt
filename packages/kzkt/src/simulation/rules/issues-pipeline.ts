import { findStormErrors, type StormErrors } from "../storm-errors";
import { attachFailingNodes } from "./failing-nodes";
import { isEmpty, matchSubjects } from "./matcher";

import type { RuleContext } from "./context";
import type { Edge, IgnoreEntry } from "kzkt/design/design";
import type { Rule, Severity } from "kzkt/registry/rule";
import type { Issue, IssueSubject } from "kzkt/simulation/output";

/**
 * Rules in, issues out — then both lists ranked as one.
 *
 * The solver's issues and the registry's are different claims: one is a fact
 * about an iteration, the other is a claim about a design. They share a shape
 * and a surface, so they share a comparator, but they are produced by separate
 * mechanisms and `SolveResult.issues` stays solver-only.
 */

/**
 * The order a collapsed surface depends on. It has to be total and it has to be
 * free of anything ambient — no clock, no locale-sensitive comparison — for the
 * same reason `solve()` is pure: identical inputs, identical output, every time.
 */
const SEVERITY_RANK: Record<Severity, number> = { error: 2, warn: 1, info: 0 };

/** The message of a rule, with the errors of both states where the design is in a retry storm. */
const writeMessage = (rule: Rule, stormErrors: StormErrors | undefined): string => {
  const { inStorm, beforeStorm } = stormErrors ?? {};
  const hasBothShares = inStorm !== undefined && beforeStorm !== undefined;
  if (rule.messageInStorm === undefined || !hasBothShares) return rule.message;
  const inBothStates = rule.messageInStorm
    .replace("{inStorm}", inStorm)
    .replace("{beforeStorm}", beforeStorm);
  return `${rule.message} ${inBothStates}`;
};

/**
 * One issue per rule, with every subject it matched listed on it.
 *
 * Not one issue per subject: a collapsed row saying "3 nodes" beats the same
 * sentence printed three times, which is the difference between a surface that
 * ranks and one that nags.
 *
 * A rule that matches nothing produces nothing. There is no "passed" issue —
 * an advisory surface listing what is fine is a surface nobody reads.
 */
export const evaluateRules = (rules: readonly Rule[], context: RuleContext): Issue[] => {
  const stormErrors = findStormErrors(context.solution);
  return rules.flatMap((rule) => {
    const subjects = matchSubjects(rule.match, context);
    if (isEmpty(subjects)) return [];

    const named: IssueSubject[] = [
      ...[...subjects.nodes].map((id) => ({ kind: "node" as const, id })),
      ...[...subjects.edges].map((id) => ({ kind: "edge" as const, id })),
    ];

    return [
      {
        ruleId: rule.id,
        severity: rule.severity,
        subjects: named,
        title: rule.title,
        message: writeMessage(rule, stormErrors),
        meaning: rule.meaning,
        howToFix: rule.howToFix,
      },
    ];
  });
};

/** An issue of the solver says that the figures have no end value, so it counts everywhere. */
const isSolverIssueId = (ruleId: string): boolean => ruleId.startsWith("solve.");

const toSubjectKey = ({ kind, id }: IssueSubject): string => `${kind}:${id}`;

/** Whether an entry switches the rule of an issue off at this place. */
const isOffAt = (issue: Issue, placeId: string, off: readonly IgnoreEntry[]): boolean =>
  off.some(({ rule, at }) => rule === issue.ruleId && (at === undefined || at === placeId));

/** Whether a rule only reports at a subject of its issue, so that it takes the place of no rule. */
export type OnlyReports = (issue: Issue, subject: IssueSubject) => boolean;

/**
 * The places that an issue speaks for: its subjects, and the node that each of its edges calls. A
 * switched-off place covers only itself, so that nothing else is hidden with it. A subject where
 * the rule only reports covers nothing.
 */
const listCoveredKeys = (
  issue: Issue,
  calledByEdge: ReadonlyMap<string, string>,
  off: readonly IgnoreEntry[],
  onlyReports: OnlyReports,
): string[] =>
  issue.subjects.flatMap((subject) => {
    if (onlyReports(issue, subject)) return [];
    const isCalling = subject.kind === "edge" && !isOffAt(issue, subject.id, off);
    const called = isCalling ? calledByEdge.get(subject.id) : undefined;
    const key = toSubjectKey(subject);
    return called === undefined ? [key] : [key, toSubjectKey({ kind: "node", id: called })];
  });

/**
 * A rule yields, on a node or an edge, to a rule of its `supersededBy` that is about the same one.
 * To the solver it yields everywhere. What fired counts, also where it yielded in its turn.
 */
const findReportedIssues = (
  issues: readonly Issue[],
  rules: readonly Rule[],
  edges: readonly Edge[],
  off: readonly IgnoreEntry[],
  onlyReports: OnlyReports,
): Issue[] => {
  const calledByEdge = new Map(edges.map((edge) => [edge.id, edge.to.nodeId]));
  const yieldsTo = new Map(rules.map((rule) => [rule.id, new Set(rule.supersededBy)]));

  return issues.flatMap((issue) => {
    const superseders = issues.filter((other) => yieldsTo.get(issue.ruleId)?.has(other.ruleId));
    if (superseders.length === 0) return [issue];
    const isEverywhere = superseders.some(
      (other) =>
        isSolverIssueId(other.ruleId) &&
        !off.some(({ rule, at }) => rule === other.ruleId && at === undefined),
    );
    if (isEverywhere) return [];

    const covered = new Set(
      superseders.flatMap((other) => listCoveredKeys(other, calledByEdge, off, onlyReports)),
    );
    const subjects = issue.subjects.filter((subject) => !covered.has(toSubjectKey(subject)));
    if (subjects.length === issue.subjects.length) return [issue];
    return subjects.length === 0 ? [] : [{ ...issue, subjects }];
  });
};

/**
 * Severity first, then how much of the design an issue implicates, then the
 * rule id so the order is total rather than merely mostly-decided.
 *
 * Subject count as the second key is a claim worth stating: between two errors,
 * the one naming four nodes is more likely to be the structural problem and the
 * one naming a single edge more likely to be a detail of it. It is a heuristic,
 * not a truth, and it is the only ranking signal available that is not severity.
 */
const compareByRank = (left: Issue, right: Issue): number =>
  SEVERITY_RANK[right.severity] - SEVERITY_RANK[left.severity] ||
  right.subjects.length - left.subjects.length ||
  (left.ruleId < right.ruleId ? -1 : left.ruleId > right.ruleId ? 1 : 0);

/**
 * Everything the surface shows, in the order it shows it.
 *
 * `compareByRank` is total, so the merge order below cannot leak into the result — the
 * two lists could be concatenated either way round and this would return the
 * same sequence. Sorting in place is safe because `findReportedIssues` already
 * returned a fresh array; `toSorted` would say so more plainly but is ES2023,
 * and this project's lib is ES2022 on purpose.
 */
export const collectIssues = (rules: readonly Rule[], context: RuleContext): Issue[] =>
  collectSplitIssues(rules, context, []).issues;

/** The part of an issue that `ignore` switches off, and the part that counts. */
export const splitIssue = (
  issue: Issue,
  entries: readonly IgnoreEntry[],
): { counted: Issue | undefined; ignored: Issue | undefined } => {
  const ofRule = entries.filter((entry) => entry.rule === issue.ruleId);
  if (ofRule.some(({ at }) => at === undefined)) return { counted: undefined, ignored: issue };

  const places = new Set(ofRule.map(({ at }) => at));
  const ignored = issue.subjects.filter(({ id }) => places.has(id));
  if (ignored.length === 0) return { counted: issue, ignored: undefined };

  const counted = issue.subjects.filter(({ id }) => !places.has(id));
  return {
    counted: counted.length === 0 ? undefined : { ...issue, subjects: counted },
    ignored: { ...issue, subjects: ignored },
  };
};

export interface SplitIssues {
  issues: Issue[];
  ignored: Issue[];
}

/**
 * The issues with those that `ignore` names apart. The split is after a sharper rule took its
 * places, so the general one does not come back, and before the failing nodes are placed, so that a
 * node goes with its own cause.
 */
export const collectSplitIssues = (
  rules: readonly Rule[],
  context: RuleContext,
  ignore: readonly IgnoreEntry[],
  /** What is switched off and stays in the issues, as the config file's rules do in a report. */
  offElsewhere: readonly IgnoreEntry[] = [],
  /** `kzkt check` names the places of a rule in its first version. The board has no version. */
  onlyReports: OnlyReports = () => false,
): SplitIssues => {
  const reported = findReportedIssues(
    [...context.solution.issues, ...evaluateRules(rules, context)],
    rules,
    context.design.edges,
    [...ignore, ...offElsewhere],
    onlyReports,
  );
  const parts = reported.map((issue) => splitIssue(issue, ignore));
  const counted = parts.flatMap((part) => part.counted ?? []).sort(compareByRank);
  const ignored = parts.flatMap((part) => part.ignored ?? []).sort(compareByRank);

  const placed = attachFailingNodes(
    [...counted, ...ignored],
    context.design,
    context.solution,
    rules,
  );
  return { issues: placed.slice(0, counted.length), ignored: placed.slice(counted.length) };
};

/**
 * The issues at the level that a config file gives their rule, in the order of that level. An issue
 * whose level changes keeps the level of its rule beside it.
 */
export const withRuleLevels = (
  issues: readonly Issue[],
  levels: ReadonlyMap<string, Severity>,
): Issue[] =>
  issues
    .map((issue) => {
      const level = levels.get(issue.ruleId);
      return level === undefined || level === issue.severity
        ? issue
        : { ...issue, severity: level, ruleSeverity: issue.severity };
    })
    .sort(compareByRank);

/** Whether a level is above another, as the order of the issues has it. */
export const isStricter = (level: Severity, than: Severity): boolean =>
  SEVERITY_RANK[level] > SEVERITY_RANK[than];

/**
 * The one issue to show on each subject, for a surface with room for one mark.
 *
 * Takes what `collectIssues` returned, in the order it returned it — "worst"
 * is defined as "first", not recomputed. That is the whole reason this lives
 * beside `compareByRank` rather than in a renderer: a mark on the board and the panel's
 * top row disagreeing about which issue matters most would be two rankings,
 * and the second one would be the one nobody knew existed.
 */
export const buildWorstIssueBySubject = (
  ranked: readonly Issue[],
  kind: IssueSubject["kind"],
): ReadonlyMap<string, Issue> =>
  ranked.reduce<Map<string, Issue>>((worst, issue) => {
    issue.subjects.forEach((subject) => {
      if (subject.kind !== kind || worst.has(subject.id)) return;
      worst.set(subject.id, issue);
    });
    return worst;
  }, new Map());

/** What changed between two lists of issues — `compareSolves`'s counterpart
 *  for the claims a ruleset makes rather than the numbers the solver does. */
export interface IssuesComparison {
  cleared: readonly Issue[];
  appeared: readonly Issue[];
}

/**
 * By `ruleId` rather than by subject — `evaluateRules`' own shape is one
 * issue per rule, so "did this claim stop/start being true" is the
 * question a fix preview actually asks, not "did the exact same subject set
 * survive." A rule whose subjects shrank from three to one still cleared for
 * the one that dropped out and still holds for the user, correctly, as
 * neither cleared nor newly appeared.
 */
export const compareIssues = (
  before: readonly Issue[],
  after: readonly Issue[],
): IssuesComparison => {
  const afterIds = new Set(after.map((issue) => issue.ruleId));
  const beforeIds = new Set(before.map((issue) => issue.ruleId));

  return {
    cleared: before.filter((issue) => !afterIds.has(issue.ruleId)),
    appeared: after.filter((issue) => !beforeIds.has(issue.ruleId)),
  };
};
