/** The longest text of an error that is kept. */
export const MAX_RESPONSE_LENGTH = 2000;

/** What is read of a body before it is cleaned. A page of an outage can hold its pictures as text. */
const MAX_READ_LENGTH = 200_000;

const HIDDEN_ELEMENTS: ReadonlySet<string> = new Set([
  "script",
  "style",
  "svg",
  "head",
  "template",
]);
const TAG_NAME = /^<([a-z][a-z\d]*)/i;
const LOOKS_LIKE_HTML = /<(?:!doctype|html|body|head|p|div|h1|title)\b/i;

const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
  "&middot;": "·",
};
const ENTITY = /&(?:amp|lt|gt|quot|#39|apos|nbsp|middot);/g;

/** The tokens of the Git providers by their prefixes, a JWT, and what follows the name of a scheme. */
const CREDENTIALS = [
  /\b(?:gh[a-z]_|github_pat_|glpat-|gloas-|gldt-)[\w-]+/g,
  /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g,
  /\b(?:basic|bearer|token)\s+[\w+/=.~-]{16,}/gi,
  /\bx-access-token:[^\s@]+/gi,
];

/** An address with its scheme, or a host and a path with a query. The rest of a path can hold a name. */
const LINK = /\b[a-z][a-z\d+.-]{0,20}:\/\/[^\s"'<>)\]]+/gi;
const QUERY_STRING = /\?[\w.~%-]+=[^\s"'<>)\]]*/g;

/** Also the invisible ones that turn the direction of a text, and the two line separators. */
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;

/** Where the markup that starts at `start` ends. An element that nobody reads goes with its content. */
const findMarkupEnd = (text: string, start: number): number => {
  if (text.startsWith("<!--", start)) {
    const end = text.indexOf("-->", start);
    return end === -1 ? text.length : end + 3;
  }
  const name = TAG_NAME.exec(text.slice(start, start + 12))?.[1]?.toLowerCase() ?? "";
  const closing = HIDDEN_ELEMENTS.has(name) ? text.indexOf(`</${name}`, start) : start;
  const end = closing === -1 ? -1 : text.indexOf(">", closing);
  return end === -1 ? text.length : end + 1;
};

/** One pass over the text, because a pattern for a tag that never closes reads the rest each time. */
const removeHtml = (text: string): string => {
  const words: string[] = [];
  const cursor = { start: text.indexOf("<"), position: 0 };
  while (cursor.start !== -1) {
    const isMarkup = /[a-z!/]/i.test(text.charAt(cursor.start + 1));
    words.push(text.slice(cursor.position, cursor.start), isMarkup ? " " : "<");
    cursor.position = isMarkup ? findMarkupEnd(text, cursor.start) : cursor.start + 1;
    cursor.start = text.indexOf("<", cursor.position);
  }
  words.push(text.slice(cursor.position));
  return words.join("").replace(ENTITY, (entity) => ENTITIES[entity] ?? entity);
};

/**
 * What another side said, made safe to show and to copy: one line, with no page markup, no link, no
 * query string and no credential. Nothing where nothing is left.
 *
 * This is the one place that does it. An `AppError` holds only text that came through here.
 */
export const toCleanText = (text: string): string | undefined => {
  const read = text.slice(0, MAX_READ_LENGTH);
  const words = LOOKS_LIKE_HTML.test(read) ? removeHtml(read) : read;
  const withoutLinks = words.replace(LINK, "[link]").replace(QUERY_STRING, "");
  const withoutCredentials = CREDENTIALS.reduce(
    (cleaned, credential) => cleaned.replace(credential, "[removed]"),
    withoutLinks,
  );
  const line = withoutCredentials.replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim();
  if (line === "") return undefined;

  return line.length <= MAX_RESPONSE_LENGTH ? line : `${line.slice(0, MAX_RESPONSE_LENGTH - 1)}…`;
};
