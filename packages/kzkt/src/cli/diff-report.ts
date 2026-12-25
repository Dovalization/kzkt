import { describeSlip } from "kzkt/design/format/slips";

import { type Paint, plain, STATUS_TONE, wrap } from "./terminal";

import type { DesignComparison, DiffResult } from "./diff";
import type { NodeImpact, SolveComparison } from "kzkt/simulation/solve-diff";

/**
 * A comparison as prose. Two renderings, one set of sentences.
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
      const caveat = entry.workloadChanged
        ? " (the workload changed too, so this is not attributable to the design alone)"
        : "";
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

  /*
   * A heading and a list, and no table. A comment renders inside a thread that
   * is already mostly prose, and the deltas are one line each — a table would
   * be scaffolding around three words.
   */
  const body = result.designs
    .map((entry) => `- ${formatSentence(entry, plain, toMarkdownText)}`)
    .join("\n");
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
