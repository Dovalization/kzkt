import type { NodeStatus } from "kzkt/primitives";
import type { Severity } from "kzkt/registry/rule";

/**
 * What every command's text for people shares: one width, one colour scheme,
 * and one way to fill a paragraph. A program reads `kzkt check --format sarif`,
 * which none of this touches.
 */

export const WIDTH = 80;

export type Tone = "bold" | "dim" | "green" | "orange" | "red" | "violet";

/** How a piece of text is painted. Plain everywhere but a terminal. */
export type Paint = (text: string, tone: Tone) => string;

export const plain: Paint = (text) => text;

const ANSI_CODE: Record<Tone, string> = {
  bold: "1",
  dim: "2",
  green: "32",
  orange: "33",
  red: "31",
  violet: "35",
};

export const ansi: Paint = (text, tone) =>
  text === "" ? text : `\u001b[${ANSI_CODE[tone]}m${text}\u001b[0m`;

/** The board's status ramp, in the nearest colours a terminal has. */
export const STATUS_TONE: Record<NodeStatus, Tone> = {
  idle: "dim",
  healthy: "green",
  queueing: "orange",
  limited: "orange",
  shedding: "orange",
  saturated: "red",
  down: "violet",
  failing: "red",
  unconverged: "red",
  "retry-storm": "red",
};

/** What a report calls a level. A rule file says `info`; a person reads "note". */
export const SEVERITY_WORD: Record<Severity, string> = {
  error: "error",
  warn: "warn",
  info: "note",
};

export const SEVERITY_TONE: Record<Severity, Tone> = {
  error: "red",
  warn: "orange",
  info: "dim",
};

// eslint-disable-next-line no-control-regex -- an escape code is what it removes
const ESCAPE_CODE = /\u001b\[\d+m/g;

/** The width a reader sees: colour codes take no column. */
const getVisibleLength = (text: string): number => [...text.replaceAll(ESCAPE_CODE, "")].length;

/**
 * Words filled to the width: the first line after one prefix, the rest after
 * another. It measures what a reader sees, so painted text wraps where plain
 * text does.
 */
export const wrap = (text: string, firstPrefix: string, restPrefix = firstPrefix): string =>
  text
    .split(" ")
    .reduce<string[]>((lines, word) => {
      const last = lines.at(-1);
      if (last === undefined) return [`${firstPrefix}${word}`];
      if (getVisibleLength(`${last} ${word}`) > WIDTH) return [...lines, `${restPrefix}${word}`];
      return [...lines.slice(0, -1), `${last} ${word}`];
    }, [])
    .join("\n");
