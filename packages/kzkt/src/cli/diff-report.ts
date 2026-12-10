import { type Paint, plain, STATUS_TONE, wrap } from "./terminal";

import type { DesignComparison, DiffResult } from "./diff";
import type { NodeImpact, SolveComparison } from "kzkt/simulation/solve-diff";

/**
 * A comparison as prose. Two renderings, one set of sentences.
 *
 * **Markdown is a comment body and nothing else.** The workflow posts it with
 * the token CI already has; this emits it. Adding an HTTP client here would put
 * a provider dependency in the Apache half of the tree, which exists to have
 * none — and it is exactly what makes the same command work unchanged under
 * GitLab CI. Phase 40
 */

export type DiffFormat = "human" | "markdown";

/** Signed, so a user never has to work out which way a number went. */
const signed = (value: number, digits: number, unit: string): string =>
  `${value > 0 ? "+" : ""}${value.toFixed(digits)}${unit}`;

const nodeMovement = (impact: NodeImpact, paint: Paint): string =>
  impact.status === undefined
    ? `${impact.nodeId} errors ${signed(impact.errorRate * 100, 2, "%")}`
    : `${impact.nodeId} ${paint(impact.status.from, STATUS_TONE[impact.status.from])} → ${paint(impact.status.to, STATUS_TONE[impact.status.to])}`;

/**
 * The deltas worth printing, and only those.
 *
 * A design comparison that moved p99 and nothing else should say one thing. The
 * alternative — four rows, three of them zero — is the shape that trains people
 * to skim past a bot.
 */
const movements = (comparison: SolveComparison, paint: Paint): string[] => [
  ...(comparison.p99Ms === 0 ? [] : [`p99 ${signed(comparison.p99Ms, 1, "ms")}`]),
  ...(comparison.errorRate === 0 ? [] : [`errors ${signed(comparison.errorRate * 100, 2, "%")}`]),
  // Availability mostly mirrors the error rate, and saying both is one change twice.
  ...(comparison.availability === 0 || comparison.errorRate !== 0
    ? []
    : [`availability ${signed(comparison.availability * 100, 2, "%")}`]),
  ...(comparison.totalRps === 0 ? [] : [`served ${signed(comparison.totalRps, 0, " rps")}`]),
  ...(comparison.appeared.length === 0 ? [] : [`added ${comparison.appeared.join(", ")}`]),
  ...(comparison.disappeared.length === 0 ? [] : [`removed ${comparison.disappeared.join(", ")}`]),
  ...comparison.affected.map((impact) => nodeMovement(impact, paint)),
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
const sentence = (entry: DesignComparison, paint: Paint): string => {
  switch (entry.kind) {
    case "added":
      return `${entry.path} — new here, so there is nothing to compare it against`;
    case "removed":
      return `${entry.path} — removed`;
    case "unchanged":
      return `${entry.path} — unchanged`;
    case "quiet":
      return `${entry.path} — changed, and it moves nothing a solver can see`;
    case "unreadable":
      return `${entry.path} — cannot be compared: ${entry.reason}`;
    case "moved": {
      const moved = movements(entry.comparison, paint).join(", ");
      const caveat = entry.workloadChanged
        ? " (the workload changed too, so this is not attributable to the design alone)"
        : "";
      return `${entry.path} — ${moved}${caveat}`;
    }
  }
};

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
    return `${result.designs.map((entry) => wrap(sentence(entry, paint), "  ", "    ")).join("\n")}\n`;
  }

  /*
   * A heading and a list, and no table. A comment renders inside a thread that
   * is already mostly prose, and the deltas are one line each — a table would
   * be scaffolding around three words.
   */
  const body = result.designs.map((entry) => `- ${sentence(entry, plain)}`).join("\n");
  const closing = isQuietResult(result)
    ? "\n\nNothing in this pull request changes what these designs do."
    : "";

  return `### What this changes\n\n${body}${closing}\n`;
};
