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

/** Where a name can break: at a space, which goes, or after a mark that joins its words, which stays. */
const BREAK_POINT = /\s+|(?<=[^\s\-_./])[-_./](?=[^\s\-_./])/g;

/** The ways to cut a name in two, one for each place that it can break. */
const listSplits = (label: string): [string, string][] =>
  [...label.matchAll(BREAK_POINT)].map((match) => {
    const isSpace = match[0].trim() === "";
    const end = isSpace ? match.index : match.index + 1;
    return [label.slice(0, end), label.slice(match.index + match[0].length)];
  });

/** The longest part of a name that no line can break: what a line must hold to cut nothing. */
export const getUnbrokenWidth = (label: string, getWidth: (text: string) => number): number => {
  const parts = label.split(/\s+|(?<=[^\s\-_./][-_./])(?=[^\s\-_./])/);
  return Math.max(...parts.map(getWidth));
};

/**
 * The two lines of a name, nearest in width, broken at a space, or after a hyphen, underscore,
 * dot or slash. Nothing for a name that cannot break.
 */
export const findBalancedSplit = (
  label: string,
  getWidth: (text: string) => number,
): string[] | undefined => {
  const splits: string[][] = listSplits(label.trim());
  const getWidestLine = (lines: string[]): number => Math.max(...lines.map(getWidth));
  return splits.reduce<string[] | undefined>(
    (chosen, candidate) =>
      chosen === undefined || getWidestLine(candidate) < getWidestLine(chosen) ? candidate : chosen,
    undefined,
  );
};

/**
 * The lines a node's name is drawn on, at most two, each no wider than `maximumWidth`.
 *
 * A name that fits is one line. A longer name takes its balanced split. A line that is still too
 * wide, which is a single long word, is cut in the middle and keeps its start and its end.
 */
export const buildNodeLabelLines = (
  label: string,
  getWidth: (text: string) => number,
  maximumWidth: number,
): string[] => {
  if (getWidth(label) <= maximumWidth) return [label];

  return (findBalancedSplit(label, getWidth) ?? [label]).map((line) =>
    buildMiddleCut(line, getWidth, maximumWidth),
  );
};
