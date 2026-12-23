import { CATEGORY_LABELS, CATEGORY_SEARCH_ALIASES } from "kzkt/registry/component";

import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * How well a search matches a component, from 0 (no match) to 1. A search of several words needs
 * each word to match, in any order. A word matches only from the start of a word: loose letters
 * and the middle of a word match nothing, so "pg" does not find Pub/Sub and "tabase" finds nothing.
 */

const EQUAL_NAME_SCORE = 1;
const NAME_WORD_SCORE = 0.97;
const EQUAL_TERM_SCORE = 0.95;
/** Of two components with an equal term, the one that lists it earlier comes first. */
const TERM_POSITION_STEP = 0.001;
const OTHER_WORD_SCORE = 0.93;
const NAME_PREFIX_SCORE = 0.9;
const PRODUCT_PREFIX_SCORE = 0.5;
/** Shorter than this, a part of a word in a product or a term is too likely to be chance. */
const PRODUCT_PREFIX_MIN_LETTERS = 3;

const normalise = (text: string): string =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "")
    .join(" ");

const splitIntoWords = (text: string): string[] => normalise(text).split(" ");

/** The name, its category, and the words that found the category before it had its label. */
const splitIntoNameWords = (component: ComponentDefinition): string[] =>
  splitIntoWords(
    `${component.title} ${CATEGORY_LABELS[component.category]} ${CATEGORY_SEARCH_ALIASES[component.category]}`,
  );

/**
 * A word of the name, whole; an equal term or product (the whole search, scored by the caller); a
 * whole word of a term, a product or the category; the start of a word of the name or the category;
 * then, from three letters, the start of a word of a term or a product.
 */
const getWordScore = (
  word: string,
  titleWords: readonly string[],
  nameWords: readonly string[],
  otherWords: readonly string[],
): number => {
  if (titleWords.includes(word)) return NAME_WORD_SCORE;
  if (nameWords.includes(word) || otherWords.includes(word)) return OTHER_WORD_SCORE;
  if (nameWords.some((nameWord) => nameWord.startsWith(word))) return NAME_PREFIX_SCORE;
  const isLongEnough = word.length >= PRODUCT_PREFIX_MIN_LETTERS;
  if (isLongEnough && otherWords.some((otherWord) => otherWord.startsWith(word)))
    return PRODUCT_PREFIX_SCORE;
  return 0;
};

export const getMatchScore = (component: ComponentDefinition, search: string): number => {
  const query = normalise(search);
  if (query === "") return EQUAL_NAME_SCORE;
  if (normalise(component.title) === query) return EQUAL_NAME_SCORE;

  const terms = component.searchTerms ?? [];
  const products = component.products ?? [];
  const titleWords = splitIntoWords(component.title);
  const nameWords = splitIntoNameWords(component);
  const otherWords = [...terms, ...products].flatMap(splitIntoWords);
  const wordScores = query
    .split(" ")
    .map((word) => getWordScore(word, titleWords, nameWords, otherWords));
  const wordScore = Math.min(...wordScores);
  if (wordScore === NAME_WORD_SCORE) return wordScore;

  const termPosition = terms.findIndex((term) => normalise(term) === query);
  if (termPosition !== -1) return EQUAL_TERM_SCORE - termPosition * TERM_POSITION_STEP;
  if (products.some((product) => normalise(product) === query)) return EQUAL_TERM_SCORE;
  return wordScore;
};

/** The components that match, best first. The sort is stable, so equal scores keep the catalogue's order. */
export const findMatchingComponents = (
  list: readonly ComponentDefinition[],
  search: string,
): ComponentDefinition[] =>
  list
    .map((component) => ({ component, score: getMatchScore(component, search) }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score)
    .map(({ component }) => component);

/** "pg" of PostgreSQL, "ddb" of DynamoDB: the same first letter, and the rest in order. */
const isAbbreviationOf = (abbreviation: string, product: string): boolean => {
  const letters = normalise(product).replaceAll(" ", "");
  if (letters[0] !== abbreviation[0]) return false;

  const lastFound = [...abbreviation.slice(1)].reduce(
    (position, letter) => (position === -1 ? -1 : letters.indexOf(letter, position + 1)),
    0,
  );
  return lastFound !== -1;
};

/**
 * The product a search found this component by, when its name did not. A row that answers
 * "Postgres" with "SQL store" has to say why, or it reads as a wrong match (A41).
 */
export const findMatchedProduct = (
  component: ComponentDefinition,
  search: string,
): string | undefined => {
  const queryWords = normalise(search)
    .split(" ")
    .filter((word) => word !== "");
  if (queryWords.length === 0) return undefined;

  const nameWords = splitIntoNameWords(component);
  const isNameMatch = queryWords.every((word) =>
    nameWords.some((nameWord) => nameWord.startsWith(word)),
  );
  if (isNameMatch) return undefined;

  const products = component.products ?? [];
  const byWord = products.find((product) =>
    splitIntoWords(product).some((productWord) =>
      queryWords.some((word) => productWord.startsWith(word)),
    ),
  );
  if (byWord !== undefined) return byWord;

  const query = normalise(search);
  const isTerm = (component.searchTerms ?? []).some((term) => normalise(term) === query);
  return isTerm ? products.find((product) => isAbbreviationOf(query, product)) : undefined;
};
