const ABBREVIATION_ENDING = /(?:^|[\s(])(?:e\.g|i\.e|vs|cf|approx)\.$/i;

const SENTENCE_BREAK = /[.!?]["')”’]*\s+(?=["“(`]?[A-Z0-9])/g;

export interface SplitSentence {
  first: string;
  rest: string;
}

/**
 * The first paragraph of a text, and what follows it. A text with no newline is one paragraph, so
 * it splits at its first sentence instead. A break is a full stop, `!` or `?`, then a space, then a
 * capital letter or a digit: a decimal such as `2.75×` has no space after its point, and `e.g.`,
 * `i.e.`, `vs.`, `cf.` and `approx.` are not ends. A text of one sentence has an empty `rest`.
 */
export const splitFirstSentence = (text: string): SplitSentence => {
  const trimmed = text.trim();

  // A blank line in a folded YAML scalar arrives as one newline.
  const paragraphEnd = trimmed.indexOf("\n");
  if (paragraphEnd >= 0) {
    return {
      first: trimmed.slice(0, paragraphEnd).trim(),
      rest: trimmed.slice(paragraphEnd + 1).trim(),
    };
  }

  for (const match of trimmed.matchAll(SENTENCE_BREAK)) {
    const endOfSentence = match.index + match[0].trimEnd().length;
    if (ABBREVIATION_ENDING.test(trimmed.slice(0, endOfSentence))) continue;

    return { first: trimmed.slice(0, endOfSentence), rest: trimmed.slice(endOfSentence).trim() };
  }

  return { first: trimmed, rest: "" };
};
