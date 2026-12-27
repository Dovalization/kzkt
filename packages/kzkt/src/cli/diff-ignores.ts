import { diffDesigns } from "kzkt/design/diff";
import { RENAMED_RULE_IDS } from "kzkt/registry/renamed-rule-ids";
import { SOLVE_FINDING_CATALOGUE } from "kzkt/simulation/solver";

import { FILE_ISSUES } from "./file-issues";

import type { Design, IgnoreEntry } from "kzkt/design/design";
import type { Rule } from "kzkt/registry/rule";

/** The titles of everything that an `ignore` entry can name. */
const buildTitles = (rules: readonly Rule[]): ReadonlyMap<string, string> =>
  new Map([
    ...rules.map((rule) => [rule.id, rule.title] as const),
    ...[...SOLVE_FINDING_CATALOGUE, ...FILE_ISSUES].map(
      (issue) => [issue.ruleId, issue.title] as const,
    ),
  ]);

const formatPlace = (
  { at }: IgnoreEntry,
  design: Design,
  nodeNames: ReadonlyMap<string, string>,
): string => {
  if (at === undefined) return "";
  const getName = (nodeId: string) => nodeNames.get(nodeId) ?? nodeId;
  const edge = design.edges.find(({ id }) => id === at);
  const place = edge ? `${getName(edge.from.nodeId)} → ${getName(edge.to.nodeId)}` : getName(at);
  return `, at ${place}`;
};

interface Side {
  design: Design;
  nodeNames: ReadonlyMap<string, string>;
}

/** What a change switches off and on again, one line for each entry, in the words of the rules. */
export const listIgnoreChanges = (before: Side, after: Side, rules: readonly Rule[]): string[] => {
  const titles = buildTitles(rules);
  const { ignoresAdded, ignoresRemoved } = diffDesigns(before.design, after.design);
  const toLine = (lead: string, side: Side) => (entry: IgnoreEntry) => {
    const title = titles.get(RENAMED_RULE_IDS[entry.rule] ?? entry.rule) ?? entry.rule;
    return `${lead}: ${title}${formatPlace(entry, side.design, side.nodeNames)}`;
  };
  return [
    ...ignoresAdded.map(toLine("Ignored", after)),
    ...ignoresRemoved.map(toLine("No longer ignored", before)),
  ];
};
