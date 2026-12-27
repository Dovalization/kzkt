import { diffDesigns } from "kzkt/design/diff";

import { getIgnoredTitle } from "./design-ignores";

import type { Design, IgnoreEntry } from "kzkt/design/design";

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
export const listIgnoreChanges = (before: Side, after: Side): string[] => {
  const { ignoresAdded, ignoresRemoved } = diffDesigns(before.design, after.design);
  const toLine = (lead: string, side: Side) => (entry: IgnoreEntry) =>
    `${lead}: ${getIgnoredTitle(entry.rule)}${formatPlace(entry, side.design, side.nodeNames)}`;

  return [
    ...ignoresAdded.map(toLine("Ignored", after)),
    ...ignoresRemoved.map(toLine("No longer ignored", before)),
  ];
};
