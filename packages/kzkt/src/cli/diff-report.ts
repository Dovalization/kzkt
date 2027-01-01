import { describeSlip } from "kzkt/design/format/slips";
import { isWorseStatus } from "kzkt/simulation/node-status";
import { STATUS_LABEL } from "kzkt/simulation/status-label";

import { type Paint, plain, STATUS_TONE, wrap } from "./terminal";
import { formatUnreadDesign } from "./unread-design";

import type { BoardChange, ChangedParts, DesignComparison, DiffResult } from "./diff";
import type { NodeStatus } from "kzkt/primitives";

/**
 * A comparison as text. A design that has figures or names to show gets its rows, in the words and
 * the formats of the board: a table in a comment, and the same rows as columns in a terminal. Each
 * other design takes one line.
 */

export type DiffFormat = "human" | "markdown";

/** How text of a file goes into a report: a path, a reason or a node id. */
type Quote = (text: string) => string;

const keepText: Quote = (text) => text;

/** In Markdown it opens no tag and no comment, ends no table cell, and starts no line. */
const toMarkdownText: Quote = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("|", "&#124;")
    .replace(/\s*[\r\n]+\s*/g, " ");

/** A name of a node goes into a comment as written, so it can start no emphasis and no link. */
const toMarkdownName: Quote = (text) => toMarkdownText(text).replace(/[\\`*_[\]~]/g, "\\$&");

/** It follows "the" in an aside on one line, and "The" under the rows. */
const WORKLOAD_CAVEAT = "workload changed too, so this is not attributable to the design alone";
const WORKLOAD_ONLY_CAVEAT = "workload changed, and the design did not";
const PROFILES_CAVEAT = "workload profiles changed, and diff does not compare them";

const listProfileCaveats = ({ profiles }: ChangedParts): string[] =>
  profiles ? [PROFILES_CAVEAT] : [];

/** What a reader must know beside the figures of a design that moved. */
const listCaveats = (changed: ChangedParts): string[] => [
  ...(changed.workload ? [changed.design ? WORKLOAD_CAVEAT : WORKLOAD_ONLY_CAVEAT] : []),
  ...listProfileCaveats(changed),
];

const formatAsides = (caveats: readonly string[]): string =>
  caveats.map((caveat) => ` (the ${caveat})`).join("");

/** What one line says of a design that has no rows. */
const formatOutcome = (entry: DesignComparison, quote: Quote): string => {
  const path = quote(entry.path);
  switch (entry.kind) {
    case "added":
      return `${path} — new here, so there is nothing to compare it against`;
    case "removed":
      return `${path} — removed`;
    case "unchanged":
      return `${path} — unchanged`;
    case "profiles-only":
      return `${path} — only its workload profiles changed, and diff does not compare them`;
    case "unreadable":
      return `${path} — cannot be compared: ${quote(entry.reason)}`;
    // Not "unchanged": a change of the file that moves no solver figure is still a change.
    case "quiet":
      return `${path} — changed, and it moves nothing a solver can see${formatAsides(listProfileCaveats(entry.changed))}`;
    case "moved":
      return `${path} — changed, and no figure of the whole design moves, nor any status${formatAsides(listCaveats(entry.changed))}`;
  }
};

const formatNames = (lead: string, names: readonly string[], quote: Quote): string[] =>
  names.length === 0 ? [] : [`${lead}: ${names.map(quote).join(", ")}.`];

/** What a design with rows shows, for a comment and for a terminal. */
interface Detail {
  figures: BoardChange["figures"];
  statuses: BoardChange["statuses"];
  /** The sentences under the rows that say what the rows cannot. */
  notes: readonly string[];
  ignores: readonly string[];
  caveats: readonly string[];
}

/** Nothing for a design with no figure, status or name to show. */
const readDetail = (entry: DesignComparison, quoteName: Quote): Detail | undefined => {
  if (entry.kind !== "moved" && entry.kind !== "quiet") return undefined;

  const { figures, statuses, unsettled, added, removed } = entry.board;
  const notes = [
    ...(unsettled === undefined
      ? []
      : [`The solver does not settle ${unsettled} the change, so there are no figures.`]),
    ...formatNames("Added", added, quoteName),
    ...formatNames("Removed", removed, quoteName),
  ];
  if (figures.length + statuses.length + notes.length === 0) return undefined;

  const caveats =
    entry.kind === "moved" ? listCaveats(entry.changed) : listProfileCaveats(entry.changed);
  return {
    figures,
    statuses,
    notes,
    ignores: entry.ignores,
    caveats: caveats.map((caveat) => `The ${caveat}.`),
  };
};

/** The rows with the first column padded to its widest, so that the values stand in a column. */
const formatColumns = (rows: readonly (readonly [string, string])[], gap: number): string[] => {
  const width = Math.max(0, ...rows.map(([label]) => label.length)) + gap;
  return rows.map(([label, values]) => `  ${label.padEnd(width)}${values}`);
};

const formatStatus = (status: NodeStatus, paint: Paint): string =>
  paint(STATUS_LABEL[status], STATUS_TONE[status]);

/** The rows of a comment, with no pipes. */
const formatBlock = (path: string, detail: Detail, paint: Paint): string => {
  const figures = detail.figures.map(
    ({ label, before, after, tone }) =>
      [label, `${before} → ${tone === "worse" ? paint(after, "bold") : after}`] as const,
  );
  const statuses = detail.statuses.map(
    ({ name, from, to }) =>
      [name, `${formatStatus(from, paint)} → ${formatStatus(to, paint)}`] as const,
  );
  const sentences = [...detail.notes, ...detail.ignores, ...detail.caveats];
  return [
    path,
    ...formatColumns(figures, 4),
    ...formatColumns(statuses, 2),
    ...sentences.map((sentence) => wrap(sentence, "  ")),
  ].join("\n");
};

const listSlipSentences = (result: DiffResult, quote: Quote): string[] =>
  result.slipsByFile.flatMap(({ path, slips }) =>
    slips.map(
      ({ line, slip }) =>
        `${quote(path)}${line === undefined ? "" : `:${line.toString()}`} — ${quote(describeSlip(slip))}`,
    ),
  );

const formatBold = (text: string): string => `**${text}**`;

const formatTable = ({ figures, statuses }: Detail): string[] => {
  const rows = [
    ...figures.map(({ label, before, after, tone }) => [
      label,
      before,
      tone === "worse" ? formatBold(after) : after,
    ]),
    ...statuses.map(({ name, from, to }) => [
      toMarkdownName(name),
      STATUS_LABEL[from],
      isWorseStatus(from, to) ? formatBold(STATUS_LABEL[to]) : STATUS_LABEL[to],
    ]),
  ];
  if (rows.length === 0) return [];

  const lines = [["Whole design", "Before", "After"], ["---", "---", "---"], ...rows];
  return [lines.map((cells) => `| ${cells.join(" | ")} |`).join("\n")];
};

/** The table of a design and what goes under it, or nothing where there is neither. */
const formatSection = (entry: DesignComparison): string | undefined => {
  const detail = readDetail(entry, toMarkdownName);
  if (detail === undefined) return undefined;

  const ignores = detail.ignores.map((line) => `- ${toMarkdownText(line)}`).join("\n");
  return [
    `#### ${toMarkdownText(entry.path)}`,
    ...formatTable(detail),
    ...detail.notes,
    ...(ignores === "" ? [] : [ignores]),
    ...detail.caveats,
  ].join("\n\n");
};

/** A design with no table takes one line. */
const formatListLine = (entry: DesignComparison): string => {
  const line = `- ${formatOutcome(entry, toMarkdownText)}`;
  return [line, ...listIgnoreLines(entry).map((each) => `  - ${toMarkdownText(each)}`)].join("\n");
};

const listIgnoreLines = (entry: DesignComparison): readonly string[] =>
  "ignores" in entry ? entry.ignores : [];

/** Whether anything here is worth a user's attention at all. */
const isQuietResult = (result: DiffResult): boolean =>
  result.designs.every((entry) => entry.kind === "unchanged");

const listUnreadSentences = (result: DiffResult, quote: Quote): string[] => [
  ...result.unread.map((file) => quote(formatUnreadDesign(file))),
  ...result.unreadInBase.map((file) => quote(`The base's copy of ${formatUnreadDesign(file)}`)),
];

/** The lines under their own heading in a comment, or nothing where there is none. */
const formatFileNotes = (sentences: readonly string[]): string =>
  sentences.length === 0
    ? ""
    : `### In the files\n\n${sentences.map((sentence) => `- ${sentence}`).join("\n")}`;

const formatEmptyBase = (result: DiffResult, format: DiffFormat): string => {
  const sentence = "Nothing to compare against — the base has no designs.";
  if (format === "human") {
    const notes = listUnreadSentences(result, keepText).map((note) => wrap(note, "", "  "));
    return `${[sentence, ...notes].join("\n")}\n`;
  }
  const notes = formatFileNotes(listUnreadSentences(result, toMarkdownText));
  return `${["### KZKT", sentence, notes].filter((part) => part !== "").join("\n\n")}\n`;
};

/** A design with rows stands apart, and the one-line ones stand together. */
const formatTerminal = (result: DiffResult, paint: Paint): string => {
  const designs = result.designs.map((entry) => {
    const detail = readDetail(entry, keepText);
    if (detail !== undefined) {
      return { text: formatBlock(entry.path, detail, paint), isBlock: true };
    }
    const ignores = listIgnoreLines(entry).map((line) => wrap(line, "  ", "    "));
    const lines = [wrap(formatOutcome(entry, keepText), "", "  "), ...ignores];
    return { text: lines.join("\n"), isBlock: false };
  });
  const files = [
    ...listUnreadSentences(result, keepText),
    ...listSlipSentences(result, keepText),
  ].map((sentence) => ({ text: wrap(sentence, "", "  "), isBlock: false }));

  const items = [...designs, ...files];
  const spaced = items.map((item, index) => {
    const isAfterBlock = items[index - 1]?.isBlock === true;
    const hasBlankLine = index > 0 && (item.isBlock || isAfterBlock);
    return hasBlankLine ? `\n${item.text}` : item.text;
  });
  return `${spaced.join("\n")}\n`;
};

/** Only the terminal text is painted and wrapped: Markdown is a comment body. */
export const formatDiff = (
  result: DiffResult,
  format: DiffFormat,
  paint: Paint = plain,
): string => {
  if (result.emptyBase) return formatEmptyBase(result, format);

  if (format === "human") return formatTerminal(result, paint);

  // The tables come first, so that a line of the list does not read as part of a design above it.
  const entries = result.designs.map((entry) => ({ entry, section: formatSection(entry) }));
  const sections = entries.flatMap(({ section }) => section ?? []);
  const list = entries
    .filter(({ section }) => section === undefined)
    .map(({ entry }) => formatListLine(entry))
    .join("\n");
  const body = [...sections, ...(list === "" ? [] : [list])].join("\n\n");
  const notes = formatFileNotes([
    ...listUnreadSentences(result, toMarkdownText),
    ...listSlipSentences(result, toMarkdownText),
  ]);
  // A design that was not read may have changed, so nothing is said of the whole.
  const isAllQuiet = isQuietResult(result) && result.unread.length === 0;
  const closing = isAllQuiet ? "Nothing in this pull request changes what these designs do." : "";
  const parts = ["### What this changes", body, closing, notes].filter((part) => part !== "");

  return `${parts.join("\n\n")}\n`;
};
