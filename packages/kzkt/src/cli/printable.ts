/**
 * Text as it goes out, to a terminal or to a CI log. A design and its file name can hold anything,
 * and a CI runner reads each line of stdout and of stderr: it acts on a line that starts with `::`,
 * and on `##[` anywhere in a line.
 */

/** Control characters but the line break, the Unicode line breaks, and the marks that reorder text. */
const UNSAFE = /(?!\n)[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu;

/** The colour codes of `ansi`, which pass where a run paints. */
// eslint-disable-next-line no-control-regex -- the escape codes are what it keeps
const COLOUR = /(\u001b\[(?:0|1|2|31|32|33|35)m)/;

/** The escape that JSON also reads, so a SARIF report stays the same document. */
const toVisible = (character: string): string =>
  `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;

export const withVisibleControls = (text: string): string => text.replace(UNSAFE, toVisible);

/** For a run that paints: the colour codes stay, and all other control characters show. */
export const withVisibleControlsButColours = (text: string): string =>
  text
    .split(COLOUR)
    .map((part, index) => (index % 2 === 1 ? part : withVisibleControls(part)))
    .join("");

export const withoutWorkflowCommands = (text: string): string =>
  text.replace(/^([^\S\n]*)::/gm, "$1\\::").replaceAll("##[", "#\\#[");
