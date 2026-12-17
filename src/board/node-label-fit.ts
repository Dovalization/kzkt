const ELLIPSIS = "…";

export const buildMiddleCut = (
  line: string,
  getWidth: (text: string) => number,
  maximumWidth: number,
): string => {
  if (getWidth(line) <= maximumWidth) return line;

  const keptCounts = Array.from({ length: line.length - 1 }, (_, index) => line.length - 1 - index);
  const cuts = keptCounts.map((keptCount) => {
    const head = line.slice(0, Math.ceil(keptCount / 2)).trimEnd();
    const tail = line.slice(line.length - Math.floor(keptCount / 2)).trimStart();

    return `${head}${ELLIPSIS}${tail}`;
  });

  return cuts.find((cut) => getWidth(cut) <= maximumWidth) ?? ELLIPSIS;
};

/**
 * The lines a node's name is drawn on, at most two, each no wider than `maximumWidth`.
 *
 * A name that fits is one line. A longer name breaks at the space that leaves the two lines
 * nearest in width. A line that is still too wide, which is a single long word, is cut in the
 * middle and keeps its start and its end.
 */
export const buildNodeLabelLines = (
  label: string,
  getWidth: (text: string) => number,
  maximumWidth: number,
): string[] => {
  if (getWidth(label) <= maximumWidth) return [label];

  const words = label.split(/\s+/).filter((word) => word !== "");
  const splits = words
    .slice(1)
    .map((_, index) => [words.slice(0, index + 1).join(" "), words.slice(index + 1).join(" ")]);
  const getWidestLine = (lines: string[]): number => Math.max(...lines.map(getWidth));
  const balanced = splits.reduce<string[] | undefined>(
    (chosen, candidate) =>
      chosen === undefined || getWidestLine(candidate) < getWidestLine(chosen) ? candidate : chosen,
    undefined,
  );

  return (balanced ?? [label]).map((line) => buildMiddleCut(line, getWidth, maximumWidth));
};
