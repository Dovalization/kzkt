const ABBREVIATION_ENDING = /(?:^|[\s(])(?:e\.g|i\.e|vs|cf|approx)\.$/i;

const SENTENCE_BREAK = /[.!?]["')”’]*\s+(?=["“(`]?[A-Z0-9])/g;

export interface SplitSentence {
  first: string;
  rest: string;
}

/**
 * The first sentence of a text, and what follows it. A break is a full stop, `!` or `?`, then a
 * space, then a capital letter or a digit: a decimal such as `2.75×` has no space after its point,
 * and `e.g.`, `i.e.`, `vs.`, `cf.` and `approx.` are not ends. A text of one sentence has an empty `rest`.
 */
export const splitFirstSentence = (text: string): SplitSentence => {
  const trimmed = text.trim();

  for (const match of trimmed.matchAll(SENTENCE_BREAK)) {
    const endOfSentence = match.index + match[0].trimEnd().length;
    if (ABBREVIATION_ENDING.test(trimmed.slice(0, endOfSentence))) continue;

    return { first: trimmed.slice(0, endOfSentence), rest: trimmed.slice(endOfSentence).trim() };
  }

  return { first: trimmed, rest: "" };
};
