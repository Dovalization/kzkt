import { type Paint, plain, SEVERITY_TONE, SEVERITY_WORD, wrap } from "./terminal";

import type { Fix, Rule, Severity } from "kzkt/registry/rule";

/**
 * What a finding means, for the person who met its id on a pull request and
 * has no app open. The same two texts the board shows when they ask why.
 */

/** The texts of an issue that no rule file declares. */
export interface IssueText {
  ruleId: string;
  severity: Severity;
  title: string;
  meaning: string;
  howToFix: string;
  /** Whether the `ignore` list of the config file can name it, which stops it from blocking. */
  isSwitchable: boolean;
}

/** One paragraph broken into lines at a word, never inside one. */
const wrapParagraph = (paragraph: string): string => wrap(paragraph, "");

/** The two texts of a finding, under the headings that the board gives them. */
const formatExplanation = (
  { meaning, howToFix }: Pick<Rule, "meaning" | "howToFix">,
  paint: Paint,
): readonly string[] => [
  paint("What it means", "bold"),
  wrapParagraph(meaning),
  "",
  paint("How to fix it", "bold"),
  wrapParagraph(howToFix),
];

/** The id, then the title in bold and the severity in its colour. */
const formatHeading = (id: string, title: string, severity: Severity, paint: Paint) => [
  paint(id, "dim"),
  `${paint(title, "bold")} (${paint(SEVERITY_WORD[severity], SEVERITY_TONE[severity])})`,
];

const FIX_SENTENCES = {
  change: (field: string) => `The board offers a fix: it sets \`${field}\` on the subject.`,
  ask: (field: string) => `The app takes you to this field: \`${field}\`, on the edge.`,
} satisfies Record<Fix["kind"], (field: string) => string>;

const formatSupersession = ({ supersededBy = [] }: Rule): string[] => {
  const ruleIds = supersededBy.filter((id) => !id.startsWith("solve."));
  const solverIds = supersededBy.filter((id) => id.startsWith("solve."));
  const sentences = [
    ...(ruleIds.length === 0
      ? []
      : [
          `Not reported on a node or an edge that ${ruleIds.join(" or ")} is about, which says more. An issue on an edge is also about the node that it calls.`,
        ]),
    ...(solverIds.length === 0
      ? []
      : [`Not reported in a design where ${solverIds.join(" or ")} also fires, which says more.`]),
  ];
  return sentences.flatMap((sentence) => ["", wrapParagraph(sentence)]);
};

const formatRuleText = (rule: Rule, paint: Paint): string =>
  [
    ...formatHeading(rule.id, rule.title, rule.severity, paint),
    "",
    ...formatExplanation(rule, paint),
    ...(rule.fix === undefined
      ? []
      : ["", wrapParagraph(FIX_SENTENCES[rule.fix.kind](rule.fix.field))]),
    ...formatSupersession(rule),
    ...(rule.introducedIn === undefined ? [] : ["", `New in kzkt ${rule.introducedIn}.`]),
  ].join("\n");

const formatIssueText = (issue: IssueText, paint: Paint): string =>
  [
    ...formatHeading(issue.ruleId, issue.title, issue.severity, paint),
    "",
    ...formatExplanation(issue, paint),
  ].join("\n");

const formatListing = (
  rules: readonly Rule[],
  issues: readonly IssueText[],
  paint: Paint,
): string => {
  const entries = [...rules.map((rule) => ({ ...rule, ruleId: rule.id })), ...issues];
  const idWidth = Math.max(...entries.map((entry) => entry.ruleId.length));
  // A long title wraps under its own column, so the ids stay a column a reader can scan.
  const titleColumn = " ".repeat(2 + idWidth + 1 + 5 + 2);
  const formatLine = (id: string, severity: Severity, title: string) =>
    wrap(
      `  ${id.padEnd(idWidth)} ${paint(SEVERITY_WORD[severity].padEnd(5), SEVERITY_TONE[severity])}  ${title}`,
      "",
      titleColumn,
    );
  return [
    paint("Rules", "bold"),
    ...entries
      .sort((one, other) => one.ruleId.localeCompare(other.ruleId))
      .map((entry) => formatLine(entry.ruleId, entry.severity, entry.title)),
    "",
    "kzkt explain <id> says what one of them means.",
  ].join("\n");
};

/** The text for one id, the list for none, and `undefined` for an id nothing declares. */
export const explainText = (
  id: string | undefined,
  rules: readonly Rule[],
  issues: readonly IssueText[],
  paint: Paint = plain,
): string | undefined => {
  if (id === undefined) return `${formatListing(rules, issues, paint)}\n`;

  const rule = rules.find((each) => each.id === id);
  if (rule !== undefined) return `${formatRuleText(rule, paint)}\n`;

  const issue = issues.find((each) => each.ruleId === id);
  return issue === undefined ? undefined : `${formatIssueText(issue, paint)}\n`;
};
