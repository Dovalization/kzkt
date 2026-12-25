import { describeSlip } from "kzkt/design/format/slips";
import { STATUS_LABEL } from "kzkt/simulation/status-label";

import { type Paint, plain, STATUS_TONE, wrap } from "./terminal";

import type { BoardChange, DesignComparison, DiffResult } from "./diff";
import type { NodeStatus } from "kzkt/primitives";
import type { NodeImpact, SolveComparison } from "kzkt/simulation/solve-diff";

/**
 * A comparison as text. A terminal gets one sentence for each design. A comment gets a table of
 * the figures for each design that has one, in the words and the formats of the board.
 */

export type DiffFormat = "human" | "markdown";

/** Signed, so a user never has to work out which way a number went. */
const formatSigned = (value: number, digits: number, unit: string): string =>
  `${value > 0 ? "+" : ""}${value.toFixed(digits)}${unit}`;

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

/** It follows "the" in a sentence of a terminal, and "The" under a table. */
const WORKLOAD_CAVEAT = "workload changed too, so this is not attributable to the design alone";

const formatNodeMovement = (impact: NodeImpact, paint: Paint, quote: Quote): string =>
  impact.status === undefined
    ? `${quote(impact.nodeId)} errors ${formatSigned(impact.errorRate * 100, 2, "%")}`
    : `${quote(impact.nodeId)} ${paint(impact.status.from, STATUS_TONE[impact.status.from])} → ${paint(impact.status.to, STATUS_TONE[impact.status.to])}`;

/**
 * The deltas worth printing, and only those.
 *
 * A design comparison that moved p99 and nothing else should say one thing. The
 * alternative — four rows, three of them zero — is the shape that trains people
 * to skim past a bot.
 */
const formatMovementLines = (comparison: SolveComparison, paint: Paint, quote: Quote): string[] => [
  ...(comparison.p99Ms === 0 ? [] : [`p99 ${formatSigned(comparison.p99Ms, 1, "ms")}`]),
  ...(comparison.errorRate === 0
    ? []
    : [`errors ${formatSigned(comparison.errorRate * 100, 2, "%")}`]),
  // Availability mostly mirrors the error rate, and saying both is one change twice.
  ...(comparison.availability === 0 || comparison.errorRate !== 0
    ? []
    : [`availability ${formatSigned(comparison.availability * 100, 2, "%")}`]),
  ...(comparison.totalRps === 0
    ? []
    : [`throughput ${formatSigned(comparison.totalRps, 0, " rps")}`]),
  ...(comparison.appeared.length === 0 ? [] : [`added ${quote(comparison.appeared.join(", "))}`]),
  ...(comparison.disappeared.length === 0
    ? []
    : [`removed ${quote(comparison.disappeared.join(", "))}`]),
  ...comparison.affected.map((impact) => formatNodeMovement(impact, paint, quote)),
];

/**
 * One line per design, in the vocabulary the three states earn.
 *
 * `unchanged` is deliberately not silent. A pull request that only re-pins an
 * edge changes a file a reviewer can see, and `routes` sits outside the
 * canonical form on purpose — so the honest report says the document is the
 * same to a solver, rather than leaving the user to wonder whether the tool
 * looked.
 */
const formatSentence = (entry: DesignComparison, paint: Paint, quote: Quote): string => {
  const path = quote(entry.path);
  switch (entry.kind) {
    case "added":
      return `${path} — new here, so there is nothing to compare it against`;
    case "removed":
      return `${path} — removed`;
    case "unchanged":
      return `${path} — unchanged`;
    case "quiet":
      return `${path} — changed, and it moves nothing a solver can see`;
    case "unreadable":
      return `${path} — cannot be compared: ${quote(entry.reason)}`;
    case "moved": {
      const moved = formatMovementLines(entry.comparison, paint, quote).join(", ");
      const caveat = entry.workloadChanged ? ` (the ${WORKLOAD_CAVEAT})` : "";
      return `${path} — ${moved}${caveat}`;
    }
  }
};

const listSlipSentences = (result: DiffResult, quote: Quote): string[] =>
  result.slipsByFile.flatMap(({ path, slips }) =>
    slips.map(
      ({ line, slip }) =>
        `${quote(path)}${line === undefined ? "" : `:${line.toString()}`} — ${quote(describeSlip(slip))}`,
    ),
  );

/** How bad a status is. A change to a higher rank is a change for the worse. */
const STATUS_RANK: Record<NodeStatus, number> = {
  idle: 0,
  healthy: 0,
  queueing: 1,
  limited: 1,
  shedding: 1,
  saturated: 2,
  down: 3,
};

const formatBold = (text: string): string => `**${text}**`;

const formatTable = ({ figures, statuses }: BoardChange): string[] => {
  const rows = [
    ...figures.map(({ label, before, after, tone }) => [
      label,
      before,
      tone === "worse" ? formatBold(after) : after,
    ]),
    ...statuses.map(({ name, from, to }) => [
      toMarkdownName(name),
      STATUS_LABEL[from],
      STATUS_RANK[to] > STATUS_RANK[from] ? formatBold(STATUS_LABEL[to]) : STATUS_LABEL[to],
    ]),
  ];
  if (rows.length === 0) return [];

  const lines = [["Whole design", "Before", "After"], ["---", "---", "---"], ...rows];
  return [lines.map((cells) => `| ${cells.join(" | ")} |`).join("\n")];
};

const formatNames = (lead: string, names: readonly string[]): string[] =>
  names.length === 0 ? [] : [`${lead}: ${names.map(toMarkdownName).join(", ")}.`];

/** The table of a design and what goes under it, or nothing where there is neither. */
const formatSection = (entry: DesignComparison): string | undefined => {
  if (entry.kind !== "moved" && entry.kind !== "quiet") return undefined;

  const { board } = entry;
  const blocks = [
    ...formatTable(board),
    ...(board.unsettled === undefined
      ? []
      : [`The solver does not settle ${board.unsettled} the change, so there are no figures.`]),
    ...formatNames("Added", board.added),
    ...formatNames("Removed", board.removed),
  ];
  if (blocks.length === 0) return undefined;

  const caveat = entry.kind === "moved" && entry.workloadChanged ? [`The ${WORKLOAD_CAVEAT}.`] : [];
  return [`#### ${toMarkdownText(entry.path)}`, ...blocks, ...caveat].join("\n\n");
};

/** A design with no table takes one line. */
const formatListLine = (entry: DesignComparison): string =>
  entry.kind === "moved"
    ? `- ${toMarkdownText(entry.path)} — changed, and no figure or status moves`
    : `- ${formatSentence(entry, plain, toMarkdownText)}`;

/** Whether anything here is worth a user's attention at all. */
const isQuietResult = (result: DiffResult): boolean =>
  result.designs.every((entry) => entry.kind === "unchanged");

/** Only the terminal text is painted and wrapped: Markdown is a comment body. */
export const formatDiff = (
  result: DiffResult,
  format: DiffFormat,
  paint: Paint = plain,
): string => {
  if (result.emptyBase) {
    return format === "markdown"
      ? "### KZKT\n\nNothing to compare against — the base has no designs.\n"
      : "Nothing to compare against — the base has no designs.\n";
  }

  if (result.designs.length === 0) {
    return format === "markdown" ? "### KZKT\n\nNo designs found.\n" : "No designs found.\n";
  }

  if (format === "human") {
    const sentences = [
      ...result.designs.map((entry) => formatSentence(entry, paint, keepText)),
      ...listSlipSentences(result, keepText),
    ];
    return `${sentences.map((sentence) => wrap(sentence, "  ", "    ")).join("\n")}\n`;
  }

  // The tables come first, so that a line of the list does not read as part of a design above it.
  const entries = result.designs.map((entry) => ({ entry, section: formatSection(entry) }));
  const sections = entries.flatMap(({ section }) => section ?? []);
  const list = entries
    .filter(({ section }) => section === undefined)
    .map(({ entry }) => formatListLine(entry))
    .join("\n");
  const body = [...sections, ...(list === "" ? [] : [list])].join("\n\n");
  const slipSentences = listSlipSentences(result, toMarkdownText);
  const notes =
    slipSentences.length === 0
      ? ""
      : `\n\n### In the files\n\n${slipSentences.map((sentence) => `- ${sentence}`).join("\n")}`;
  const closing = isQuietResult(result)
    ? "\n\nNothing in this pull request changes what these designs do."
    : "";

  return `### What this changes\n\n${body}${closing}${notes}\n`;
};
