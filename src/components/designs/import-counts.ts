import { formatRps } from "kzkt/simulation/figure-format";

import { plural } from "@/shared/lib/format";

import type { Design } from "kzkt/design/design";
import type { AssumedSummary, Skipped } from "kzkt/design/import-result";

export interface ImportRow {
  label: string;
  value: string;
}

/** One row for each kind of value that the import worked out, and the count of them all. */
export const buildInferredRows = (
  summary: AssumedSummary,
  design: Design,
): { rows: ImportRow[]; count: number } => {
  const entryNames = summary.entryNodeIds.map(
    (nodeId) => design.nodes.find((node) => node.id === nodeId)?.label ?? nodeId,
  );
  const counted = [
    { label: "Components of nodes", count: summary.componentCount },
    { label: "Modes of edges", count: summary.modeCount },
    { label: "Directions of edges", count: summary.directionCount },
  ].filter((each) => each.count > 0);
  const rate = summary.rps;
  const rows: ImportRow[] = [
    ...counted.map((each) => ({ label: each.label, value: String(each.count) })),
    ...(entryNames.length > 0
      ? [{ label: "Entry of the client", value: entryNames.join(", ") }]
      : []),
    ...(rate === undefined
      ? []
      : [{ label: "Rate of the client", value: `${formatRps(rate)} rps` }]),
  ];

  return {
    rows,
    count:
      counted.reduce((total, each) => total + each.count, 0) +
      entryNames.length +
      (rate === undefined ? 0 : 1),
  };
};

export interface SkippedGroup {
  reason: string;
  rows: ImportRow[];
}

/** `ConfigMap/name` in a manifest has a kind; a system or a service in a trace has none. */
const splitSkippedLabel = (label: string): { kind: string; name: string } => {
  const slash = label.indexOf("/");
  return slash === -1
    ? { kind: "", name: label }
    : { kind: label.slice(0, slash), name: label.slice(slash + 1) };
};

/** One row for each thing, and one row with a count for a kind that has many. */
const buildRowsOfReason = (entries: readonly Skipped[]): ImportRow[] => {
  const parts = entries.map((each) => splitSkippedLabel(each.label));

  return [...new Set(parts.map((each) => each.kind))].flatMap((kind): ImportRow[] => {
    const ofKind = parts.filter((each) => each.kind === kind);
    if (kind === "") return ofKind.map((each) => ({ label: each.name, value: "" }));
    const [first] = ofKind;
    return [
      { label: kind, value: ofKind.length === 1 && first ? first.name : String(ofKind.length) },
    ];
  });
};

/** What an import left out, in the groups of the reasons, in the order the import gave them. */
export const buildSkippedGroups = (entries: readonly Skipped[]): SkippedGroup[] =>
  [...new Set(entries.map((each) => each.reason))].map((reason) => ({
    reason,
    rows: buildRowsOfReason(entries.filter((each) => each.reason === reason)),
  }));

export const formatNodeCount = (design: Design): string =>
  plural(design.nodes.length, "node", "nodes");
