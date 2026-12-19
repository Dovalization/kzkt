/**
 * The words the Why panel prints for the labels of a derivation. The engine's labels are identifiers
 * (`replicaCapacityRps`) that the CLI prints and the tests read, so the screen maps them here and the
 * engine keeps them.
 */
const TERM_TITLES: Readonly<Record<string, string>> = {
  offered: "Offered",
  conforming: "Conforming",
  reads: "Reads",
  writes: "Writes",
  writeCost: "Write cost",
  writeSlowdown: "Write slowdown",
  replicas: "Replicas",
  replicaCapacityRps: "Capacity per replica",
  shards: "Shards",
  hottestShardShare: "Hottest shard share",
  threads: "Threads",
  ownWork: "Own work",
  callWait: "Call wait",
  poolWait: "Pool wait",
};

export const toTermTitle = (label: string): string => TERM_TITLES[label] ?? label;

const toLowercaseFirstLetter = (text: string): string =>
  text.charAt(0).toLowerCase() + text.slice(1);

const LABELS_LONGEST_FIRST = Object.keys(TERM_TITLES).sort(
  (left, right) => right.length - left.length,
);
const LABEL_PATTERN = new RegExp(`\\b(${LABELS_LONGEST_FIRST.join("|")})\\b`, "g");

/** An equation with each label of its terms in words, in lower case inside the sentence. */
export const toTitledEquation = (equation: string): string =>
  equation.replace(LABEL_PATTERN, (label) => toLowercaseFirstLetter(toTermTitle(label)));

const BREAKS_AFTER = new Set(["=", "/", "÷", "×", "+", "−"]);
const NO_BREAK_SPACE = "\u00a0";

/**
 * An equation that wraps only after an operator or a comma. The words of a term ("capacity per
 * replica") hold together, so a line never ends inside one.
 */
export const toWrappableEquation = (equation: string): string => {
  const words = equation.split(" ");

  return words
    .map((word, index) => {
      if (index === words.length - 1) return word;
      const canBreakAfter = BREAKS_AFTER.has(word) || word.endsWith(",");
      return word + (canBreakAfter ? " " : NO_BREAK_SPACE);
    })
    .join("");
};
