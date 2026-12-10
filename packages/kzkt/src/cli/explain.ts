import { type Paint, plain, SEVERITY_TONE, wrap } from "./terminal";

import type { Rule, Severity } from "kzkt/registry/rule";

/**
 * What a finding means, for the person who met its id on a pull request and
 * has no app open. The same paragraphs the board shows when they ask why.
 */

export interface SolverFindingText {
  ruleId: string;
  severity: Severity;
  title: string;
  explain: string;
}

/** One paragraph broken into lines at a word, never inside one. */
const wrapped = (paragraph: string): string => wrap(paragraph, "");

const paragraphs = (text: string): string =>
  text
    .split("\n")
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "")
    .map(wrapped)
    .join("\n\n");

/** The id, then the title in bold and the severity in its colour. */
const heading = (id: string, title: string, severity: Severity, kind: string, paint: Paint) => [
  paint(id, "dim"),
  `${paint(title, "bold")} (${paint(severity, SEVERITY_TONE[severity])}, ${kind})`,
];

const ruleText = (rule: Rule, paint: Paint): string =>
  [
    ...heading(rule.id, rule.title, rule.severity, "a rule", paint),
    "",
    paragraphs(rule.explain),
    ...(rule.fix === undefined
      ? []
      : ["", wrapped(`The board offers a fix: it sets \`${rule.fix.field}\` on the subject.`)]),
    ...(rule.supersededBy === undefined || rule.supersededBy.length === 0
      ? []
      : [
          "",
          wrapped(
            `Not reported in a design where ${rule.supersededBy.join(" or ")} also fires, which says more.`,
          ),
        ]),
    ...(rule.introducedIn === undefined ? [] : ["", `New in kzkt ${rule.introducedIn}.`]),
  ].join("\n");

const solverText = (finding: SolverFindingText, paint: Paint): string =>
  [
    ...heading(finding.ruleId, finding.title, finding.severity, "from the solver", paint),
    "",
    paragraphs(finding.explain),
  ].join("\n");

const listing = (
  rules: readonly Rule[],
  solverFindings: readonly SolverFindingText[],
  paint: Paint,
): string => {
  const idWidth = Math.max(
    ...rules.map((rule) => rule.id.length),
    ...solverFindings.map((finding) => finding.ruleId.length),
  );
  // A long title wraps under its own column, so the ids stay a column a reader can scan.
  const titleColumn = " ".repeat(2 + idWidth + 1 + 5 + 2);
  const line = (id: string, severity: Severity, title: string) =>
    wrap(
      `  ${id.padEnd(idWidth)} ${paint(severity.padEnd(5), SEVERITY_TONE[severity])}  ${title}`,
      "",
      titleColumn,
    );
  return [
    paint("Rules", "bold"),
    ...[...rules]
      .sort((one, other) => one.id.localeCompare(other.id))
      .map((rule) => line(rule.id, rule.severity, rule.title)),
    "",
    paint("From the solver", "bold"),
    ...[...solverFindings]
      .sort((one, other) => one.ruleId.localeCompare(other.ruleId))
      .map((finding) => line(finding.ruleId, finding.severity, finding.title)),
    "",
    "kzkt explain <id> says what one of them means.",
  ].join("\n");
};

/** The text for one id, the list for none, and `undefined` for an id nothing declares. */
export const explainText = (
  id: string | undefined,
  rules: readonly Rule[],
  solverFindings: readonly SolverFindingText[],
  paint: Paint = plain,
): string | undefined => {
  if (id === undefined) return `${listing(rules, solverFindings, paint)}\n`;

  const rule = rules.find((each) => each.id === id);
  if (rule !== undefined) return `${ruleText(rule, paint)}\n`;

  const finding = solverFindings.find((each) => each.ruleId === id);
  return finding === undefined ? undefined : `${solverText(finding, paint)}\n`;
};
