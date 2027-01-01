import { CONFIG_FILE, type FailOn } from "./config";
import { formatCount, listByLevel, listIssues, SEVERITY_NOUN } from "./issue-groups";
import { getCountedSeverity } from "./stricter";
import { isUnreadFailing } from "./unread-design";

import type { Annotation, Report } from "./reporters";
import type { Severity } from "kzkt/registry/rule";

/**
 * Whether `check` fails, and the line that says so: the verdict first, then the one reason that
 * decided it.
 */

export const BLOCKS_AT: Record<FailOn, ReadonlySet<Severity>> = {
  error: new Set<Severity>(["error"]),
  warn: new Set<Severity>(["error", "warn"]),
  never: new Set<Severity>(),
};

/** Where `failOn` comes from, which is where a person changes it. */
export type FailOnSource = "flag" | "config" | "default";

export interface VerdictInput {
  report: Report;
  failOn: FailOn;
  failOnSource: FailOnSource;
  /** Files that look like designs and were not read. */
  unreadCount: number;
  /** Files of a version that this build cannot read, which the report has among the rejected. */
  unsupportedCount: number;
}

export interface Verdict {
  isFailing: boolean;
  line: string;
}

const formatFileCounts = (notChecked: number, notRead: number): string => {
  const parts = [
    ...(notChecked === 0
      ? []
      : [`${formatCount(notChecked, "file")} ${notChecked === 1 ? "was" : "were"} not checked`]),
    ...(notRead === 0
      ? []
      : [`${formatCount(notRead, "file")} ${notRead === 1 ? "was" : "were"} not read`]),
  ];
  return parts.join(", and ");
};

const formatFailOn = (failOn: FailOn, source: FailOnSource): string => {
  if (source === "flag") return `failOn is ${failOn} (--fail-on)`;
  if (source === "config") return `failOn is ${failOn} in ${CONFIG_FILE}`;
  return `failOn is ${failOn} (the default). Set it in ${CONFIG_FILE}`;
};

/** The issues at a level that fails, which pass because their rule is stricter in this version. */
const formatNotBlockingYet = (held: readonly Annotation[]): string => {
  const [first] = held;
  const isOne = held.length === 1;
  const count = listByLevel(held, " and ");
  const since = first?.stricter?.since ?? "";
  const doesNotBlock = `${isOne ? "does" : "do"} not block yet`;
  if (held.every((issue) => issue.stricter?.change !== "higher-level")) {
    return `${count} ${isOne ? "is" : "are"} new in kzkt ${since} and ${doesNotBlock}.`;
  }

  const levelsBefore = new Set(
    held.map((issue) =>
      issue.stricter?.change === "higher-level" ? issue.stricter.levelBefore : undefined,
    ),
  );
  const [levelBefore] = levelsBefore;
  if (levelsBefore.size === 1 && levelBefore !== undefined) {
    const noun = SEVERITY_NOUN[levelBefore];
    const was = isOne ? `was a ${noun}` : `were ${noun}s`;
    return `${count} ${was} before kzkt ${since} and ${doesNotBlock}.`;
  }
  return `${count} ${doesNotBlock}: kzkt ${since} made their rules stricter.`;
};

const formatIgnored = (held: readonly Annotation[]): string => {
  const isByConfig = held.every((issue) => !issue.isIgnored && issue.isIgnoredByConfig);
  const isByDesign = held.every((issue) => issue.isIgnored);
  const where = isByConfig ? ` in ${CONFIG_FILE}` : isByDesign ? " in the design" : "";
  return `${listByLevel(held, " and ")} ${held.length === 1 ? "is" : "are"} ignored${where}.`;
};

/**
 * The issues that the config file holds below the level that fails, where each is at one level
 * there. Nothing where the levels differ: the sentence then is about `failOn`.
 */
const formatLowered = (lowered: readonly Annotation[]): string | undefined => {
  const [first] = lowered;
  const levels = new Set(lowered.map((issue) => issue.severity));
  if (first === undefined || levels.size > 1) return undefined;
  const byRuleLevel = lowered.map((issue) => ({
    ...issue,
    severity: issue.ruleSeverity ?? issue.severity,
  }));
  const noun = SEVERITY_NOUN[first.severity];
  const isNow = lowered.length === 1 ? `is a ${noun}` : `are ${noun}s`;
  return `${listByLevel(byRuleLevel, " and ")} ${isNow} in ${CONFIG_FILE}.`;
};

const readPassReason = (input: VerdictInput, issues: readonly Annotation[]): string => {
  const { failOn, failOnSource } = input;
  if (failOn === "never") {
    return `failOn is never${failOnSource === "flag" ? " (--fail-on)" : ""}.`;
  }

  const atFailingLevel = issues.filter((issue) => BLOCKS_AT[failOn].has(issue.severity));
  const isIgnored = (issue: Annotation) =>
    issue.isIgnored === true || issue.isIgnoredByConfig === true;
  const stricter = atFailingLevel.filter((issue) => !isIgnored(issue) && issue.stricter);
  if (stricter.length > 0) return formatNotBlockingYet(stricter);

  const ignored = atFailingLevel.filter(isIgnored);
  if (ignored.length > 0) return formatIgnored(ignored);

  const lowered = issues.filter(
    (issue) =>
      !issue.isIgnored &&
      issue.ruleSeverity !== undefined &&
      BLOCKS_AT[failOn].has(issue.ruleSeverity) &&
      !BLOCKS_AT[failOn].has(issue.severity),
  );
  const loweredReason = formatLowered(lowered);
  if (loweredReason !== undefined) return loweredReason;

  if (issues.every((issue) => issue.isIgnored)) return "nothing to report.";
  return `${formatFailOn(failOn, failOnSource)}.`;
};

export const readVerdict = (input: VerdictInput): Verdict => {
  const { report, failOn, failOnSource, unreadCount, unsupportedCount } = input;
  if (unsupportedCount > 0) {
    const files =
      unsupportedCount === 1 ? "this file needs" : `${unsupportedCount.toString()} files need`;
    return { isFailing: true, line: `No verdict: ${files} a newer kzkt.` };
  }

  const issues = listIssues(report);
  const blocking = issues.filter((issue) => {
    const counted = getCountedSeverity(issue);
    return counted !== undefined && BLOCKS_AT[failOn].has(counted);
  });
  const notChecked = report.rejected.length;
  const failingUnread = isUnreadFailing(report.versions.engine) ? unreadCount : 0;
  // A file that was not read is said also where it does not fail, so the line never reads as whole.
  const notReadAfter = unreadCount > failingUnread ? ` ${formatFileCounts(0, unreadCount)}.` : "";
  const isFailing = blocking.length > 0 || notChecked > 0 || failingUnread > 0;

  if (!isFailing) {
    return { isFailing, line: `The check passes: ${readPassReason(input, issues)}${notReadAfter}` };
  }

  const files = formatFileCounts(notChecked, failingUnread);
  if (files === "") {
    const what = listByLevel(blocking, " and ");
    // Only where the config file states the level of each: a sentence that claims one more is false.
    const isByConfig = blocking.every((issue) => issue.ruleSeverity !== undefined);
    const reason = isByConfig
      ? `, set in ${CONFIG_FILE}`
      : `: ${formatFailOn(failOn, failOnSource)}`;
    return { isFailing, line: `The check fails on ${what}${reason}.${notReadAfter}` };
  }
  const issuesBlock =
    blocking.length === 0
      ? ""
      : `${formatCount(blocking.length, "issue")} ${blocking.length === 1 ? "blocks" : "block"}, and `;
  return { isFailing, line: `The check fails: ${issuesBlock}${files}.${notReadAfter}` };
};
