/**
 * The words the Formula prints for the labels of a derivation. The engine's labels are identifiers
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
  ownWork: "Mean own work",
  callWait: "Mean call wait",
  poolWait: "Mean pool wait",
};

export const toTermTitle = (label: string): string => TERM_TITLES[label] ?? label;

/** A term's words inside a sentence, in lower case: "capacity per replica". */
export const toTermWords = (label: string): string => {
  const title = toTermTitle(label);
  return title.charAt(0).toLowerCase() + title.slice(1);
};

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
