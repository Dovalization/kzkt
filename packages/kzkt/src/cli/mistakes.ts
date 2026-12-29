import { DESIGN_EXTENSION } from "kzkt/design/format/discover";

/** What the command line says about a mistake: what was wrong, and what to type. */

/** The most changes of one character that still make a known word the one that was meant. */
const FARTHEST = 2;

/**
 * The last row of the edit table of one word against the other. The first row says what a match
 * costs that starts at each character of the other word.
 */
const buildEditRow = (from: string, to: string, firstRow: readonly number[]): readonly number[] =>
  [...from].reduce<readonly number[]>(
    (previousRow, fromCharacter, fromIndex) =>
      [...to].reduce<number[]>(
        (row, toCharacter, toIndex) => [
          ...row,
          Math.min(
            (row[toIndex] ?? 0) + 1,
            (previousRow[toIndex + 1] ?? 0) + 1,
            (previousRow[toIndex] ?? 0) + (fromCharacter === toCharacter ? 0 : 1),
          ),
        ],
        [fromIndex + 1],
      ),
    firstRow,
  );

/** The number of characters to add, take out or change to turn one word into the other. */
const countEdits = (from: string, to: string): number => {
  const skippedCharacters = Array.from({ length: to.length + 1 }, (_, index) => index);
  return buildEditRow(from, to, skippedCharacters)[to.length] ?? 0;
};

/** The same, to the part of the other word that is nearest. */
const countEditsToPart = (from: string, to: string): number => {
  const freeStart = Array.from({ length: to.length + 1 }, () => 0);
  return Math.min(...buildEditRow(from, to, freeStart));
};

const findClosest = (
  known: readonly string[],
  count: (word: string) => number,
): string | undefined => {
  const [closest] = known
    .map((word) => ({ word, edits: count(word) }))
    .filter(({ edits }) => edits <= FARTHEST)
    .sort((one, other) => one.edits - other.edits);
  return closest?.word;
};

/** The known word nearest to what was typed, or nothing where each one is far from it. */
export const findNearest = (typed: string, known: readonly string[]): string | undefined =>
  findClosest(known, (word) => countEdits(typed, word));

/** Too few characters are near a part of almost any name. */
const SHORTEST_PART = 6;

/** The known name that holds the part nearest to what was typed. */
export const findNearestPart = (typed: string, known: readonly string[]): string | undefined =>
  typed.length < SHORTEST_PART
    ? undefined
    : findClosest(known, (word) => countEditsToPart(typed, word));

export interface Mistake {
  problem: string;
  /** What to type in place of the mistake. */
  meant: string | undefined;
  /** Where the right words are listed. */
  pointer: string;
}

export const formatMistake = ({ problem, meant, pointer }: Mistake): string =>
  [problem, ...(meant === undefined ? [] : [`Did you mean \`${meant}\`?`]), pointer].join("\n");

export interface Search {
  /** The paths that the person gave. Empty where they gave none. */
  paths: readonly string[];
  /** The folders that were searched where no path was given. */
  folders: readonly string[];
  /** The folder names that the search does not go into. */
  skippedFolders: readonly string[];
  /** The command to run again with a path, such as `kzkt check`. */
  command: string;
}

const listAlternatives = (words: readonly string[]): string =>
  new Intl.ListFormat("en-GB", { type: "disjunction" }).format(words);

/** Where kzkt looked and what it looks for, to follow the words "no design". */
export const formatNoDesignFound = ({
  paths,
  folders,
  skippedFolders,
  command,
}: Search): string => {
  const hasPaths = paths.length > 0;
  const whereBelow = folders.length > 1 ? "in those folders and below" : "in this folder and below";
  return [
    `design found in ${listAlternatives(hasPaths ? paths : folders)}.`,
    "kzkt reads the files that end in",
    `${DESIGN_EXTENSION} and have a \`schema:\` line${hasPaths ? "" : `,\n${whereBelow}`}.`,
    `It does not look in ${listAlternatives(skippedFolders)}.`,
    ...(hasPaths ? [] : [`Give a path: ${command} designs`]),
  ].join("\n");
};
