import type { Annotation, Report } from "./reporters";
import type { Severity } from "kzkt/registry/rule";

/** The issues of a report as it prints them, and how it counts them. */

export const buildIssueGroups = (annotations: readonly Annotation[]): Annotation[][] => {
  const issues = new Map<string, Annotation[]>();
  annotations.forEach((each) => {
    const key = JSON.stringify([
      each.file,
      each.ruleId,
      each.message,
      each.profile,
      each.isIgnored,
      each.stricter?.change,
    ]);
    const places = issues.get(key);
    if (places) places.push(each);
    else issues.set(key, [each]);
  });
  return [...issues.values()];
};

export const SEVERITY_NOUN: Record<Severity, string> = {
  error: "error",
  warn: "warning",
  info: "note",
};
/** The worst level first, which is the order of a report. */
export const SEVERITIES: readonly Severity[] = ["error", "warn", "info"];

export const formatCount = (count: number, noun: string): string =>
  `${count.toString()} ${noun}${count === 1 ? "" : "s"}`;

/** "2 errors, 1 warning", or "1 error and 2 warnings" with `lastJoin`. */
export const listByLevel = (issues: readonly Annotation[], lastJoin: string): string => {
  const counts = SEVERITIES.flatMap((severity) => {
    const count = issues.filter((issue) => issue.severity === severity).length;
    return count === 0 ? [] : [formatCount(count, SEVERITY_NOUN[severity])];
  });
  const [last = "", ...others] = [...counts].reverse();
  return others.length === 0 ? last : `${others.reverse().join(", ")}${lastJoin}${last}`;
};

/** Each issue once, as the report prints it: the first of its places. */
export const listIssues = (report: Report): Annotation[] =>
  buildIssueGroups(report.annotations).flatMap(([first]) => (first ? [first] : []));

/** What the report counts, after the number of designs. Empty where there is nothing. */
export const formatIssueCount = (report: Report): string => {
  const issues = listIssues(report).filter((issue) => !issue.isIgnored);
  if (issues.length === 0) return "";

  const byLevel = listByLevel(issues, ", ");
  const hasOneLevel = new Set(issues.map((issue) => issue.severity)).size === 1;
  return hasOneLevel ? `${byLevel}.` : `${formatCount(issues.length, "issue")}: ${byLevel}.`;
};
