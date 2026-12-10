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

const WIDTH = 80;

/** One paragraph broken into lines at a word, never inside one. */
const wrapped = (paragraph: string): string =>
  paragraph
    .split(" ")
    .reduce<string[]>((lines, word) => {
      const last = lines.at(-1);
      if (last === undefined || `${last} ${word}`.length > WIDTH) return [...lines, word];
      return [...lines.slice(0, -1), `${last} ${word}`];
    }, [])
    .join("\n");

const paragraphs = (text: string): string =>
  text
    .split("\n")
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "")
    .map(wrapped)
    .join("\n\n");

const ruleText = (rule: Rule): string =>
  [
    rule.id,
    `${rule.title} (${rule.severity}, a rule)`,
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

const solverText = (finding: SolverFindingText): string =>
  [
    finding.ruleId,
    `${finding.title} (${finding.severity}, from the solver)`,
    "",
    paragraphs(finding.explain),
  ].join("\n");

const listing = (rules: readonly Rule[], solverFindings: readonly SolverFindingText[]): string => {
  const line = (id: string, severity: Severity, title: string) =>
    `  ${id.padEnd(40)} ${severity.padEnd(5)}  ${title}`;
  return [
    "Rules",
    ...rules.map((rule) => line(rule.id, rule.severity, rule.title)),
    "",
    "From the solver",
    ...solverFindings.map((finding) => line(finding.ruleId, finding.severity, finding.title)),
    "",
    "kzkt explain <id> says what one of them means.",
  ].join("\n");
};

/** The text for one id, the list for none, and `undefined` for an id nothing declares. */
export const explainText = (
  id: string | undefined,
  rules: readonly Rule[],
  solverFindings: readonly SolverFindingText[],
): string | undefined => {
  if (id === undefined) return `${listing(rules, solverFindings)}\n`;

  const rule = rules.find((each) => each.id === id);
  if (rule !== undefined) return `${ruleText(rule)}\n`;

  const finding = solverFindings.find((each) => each.ruleId === id);
  return finding === undefined ? undefined : `${solverText(finding)}\n`;
};
