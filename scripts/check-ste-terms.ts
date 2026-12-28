import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";

/**
 * The checks of `docs/reference/STE-TERMS.md` that a script can make without a word list:
 * the `Use` and `Do not use` table of the glossary, the Latin abbreviations of rule KZ-5, and the heading word cap.
 * With no file given it checks each tracked `.md` file outside `docs/adr`, `docs/roadmaps` and `docs/evidence`.
 * The full ASD-STE100 checker is the `simplifying-technical-english` skill, which a contributor
 * installs apart from this repository.
 */

export interface SteFinding {
  readonly line: number;
  readonly rule: "forbidden-synonym" | "KZ-5" | "heading-cap";
  readonly message: string;
}

export interface ForbiddenSynonym {
  readonly use: string;
  readonly forbidden: string;
}

const headingWordCap = 10;
const recordFolders = ["docs/adr/", "docs/roadmaps/", "docs/evidence/"];
// A history: what it says was so when it was written.
const recordFiles = ["ROADMAP.md"];
const changeLog = "packages/kzkt/CHANGELOG.md";
export const plainEnglishFiles = ["docs/case-study/black-friday.md", "docs/how-it-was-built.md"];
const latinAbbreviations = /\b(e\.g\.|i\.e\.|etc\.|cf\.|viz\.|et al\.)/giu;

function tableCells(row: string): string[] {
  return row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());
}

function unquote(term: string): string {
  return term
    .trim()
    .replace(/^["'`“”]+|["'`“”]+$/g, "")
    .trim();
}

function forbiddenTermsOf(cell: string): string[] {
  const codeSpans = [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "");
  const terms = codeSpans.length > 0 ? codeSpans : cell.split(",");
  return terms.map(unquote).filter((term) => term !== "");
}

const forbiddenTableHeading = "### Words to avoid in prose";

/** Reads the table under the heading "Words to avoid in prose", by the names of its columns. */
export function parseForbiddenSynonyms(markdown: string): ForbiddenSynonym[] {
  const lines = markdown.split("\n");
  const headingIndex = lines.findIndex((line) => line.trim() === forbiddenTableHeading);
  if (headingIndex === -1) return [];

  const afterHeading = lines.slice(headingIndex + 1);
  const headerIndex = afterHeading.findIndex((line) => line.trim().startsWith("|"));
  if (headerIndex === -1) return [];

  const names = tableCells(afterHeading[headerIndex] ?? "").map((name) => name.toLowerCase());
  const useColumn = names.indexOf("use");
  const doNotUseColumn = names.indexOf("do not use");
  if (useColumn === -1 || doNotUseColumn === -1) return [];

  const afterSeparator = afterHeading.slice(headerIndex + 2);
  const tableEnd = afterSeparator.findIndex((line) => !line.trim().startsWith("|"));
  const bodyRows = tableEnd === -1 ? afterSeparator : afterSeparator.slice(0, tableEnd);
  return bodyRows.flatMap((row) => {
    const cells = tableCells(row);
    const use = unquote(cells[useColumn] ?? "");
    return forbiddenTermsOf(cells[doNotUseColumn] ?? "").map((forbidden) => ({ use, forbidden }));
  });
}

function proseOnly(line: string): string {
  return line
    .replace(/`[^`]*`|"[^"]*"|“[^”]*”/g, (span) => " ".repeat(span.length))
    .replace(/\]\([^)]*\)/g, (target) => " ".repeat(target.length));
}

function escapeForPattern(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function checkSte(
  markdown: string,
  forbiddenSynonyms: readonly ForbiddenSynonym[],
): SteFinding[] {
  const fence = { open: null as string | null };
  return markdown.split("\n").flatMap((rawLine, index): SteFinding[] => {
    const line = index + 1;
    const marker = /^\s*(```+|~~~+)/.exec(rawLine)?.[1]?.[0];
    if (marker !== undefined) {
      fence.open = fence.open === null ? marker : fence.open === marker ? null : fence.open;
      return [];
    }
    if (fence.open !== null) return [];

    const prose = proseOnly(rawLine);
    const forbiddenFindings = forbiddenSynonyms
      .filter(({ forbidden }) =>
        new RegExp(
          `(?<![\\p{L}\\p{N}-])${escapeForPattern(forbidden)}(?![\\p{L}\\p{N}-])`,
          "iu",
        ).test(prose),
      )
      .map(({ use, forbidden }): SteFinding => ({
        line,
        rule: "forbidden-synonym",
        message: `Write "${use}", not "${forbidden}".`,
      }));
    const latinFindings = [...prose.matchAll(latinAbbreviations)].map((match): SteFinding => ({
      line,
      rule: "KZ-5",
      message: `Do not use the Latin abbreviation "${match[0]}". Write the English words.`,
    }));
    const heading = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(rawLine)?.[1];
    const headingWordCount =
      heading === undefined ? 0 : heading.split(/\s+/).filter((word) => /\p{L}/u.test(word)).length;
    const headingFindings: SteFinding[] =
      headingWordCount > headingWordCap
        ? [
            {
              line,
              rule: "heading-cap",
              message: `The heading has ${headingWordCount} words. The cap is ${headingWordCap}.`,
            },
          ]
        : [];

    return [...forbiddenFindings, ...latinFindings, ...headingFindings];
  });
}

/**
 * The records keep the words they were written with, so the default scope leaves them out.
 * The two files in `plainEnglishFiles` are plain English, because their value is an argument (DOCS.md §7).
 */
export function isInDefaultScope(trackedPath: string): boolean {
  return (
    trackedPath.endsWith(".md") &&
    !recordFolders.some((folder) => trackedPath.startsWith(folder)) &&
    !plainEnglishFiles.includes(trackedPath) &&
    !recordFiles.includes(trackedPath)
  );
}

/** A released section of the change log says what was so at its release. */
export function toCheckedText(path: string, text: string): string {
  const released = path === changeLog ? text.search(/^## \d+\.\d+/mu) : -1;
  return released === -1 ? text : text.slice(0, released);
}

function trackedFilesInDefaultScope(): string[] {
  return execFileSync("git", ["ls-files"], { encoding: "utf8" })
    .split("\n")
    .filter(isInDefaultScope);
}

interface Options {
  readonly glossaryPath: string;
  readonly paths: readonly string[];
}

function parseArguments(argumentsList: readonly string[], options: Options): Options {
  const [argument, ...rest] = argumentsList;
  if (argument === undefined) return options;
  if (argument === "--glossary") {
    const [glossaryPath, ...afterGlossary] = rest;
    if (glossaryPath === undefined) throw new Error("`--glossary` needs a file.");
    return parseArguments(afterGlossary, { ...options, glossaryPath });
  }
  if (argument.startsWith("-")) throw new Error(`Unknown option \`${argument}\`.`);
  return parseArguments(rest, { ...options, paths: [...options.paths, argument] });
}

export function main(argumentsList: readonly string[]): number {
  try {
    const { glossaryPath, paths } = parseArguments(argumentsList, {
      glossaryPath: "docs/reference/GLOSSARY.md",
      paths: [],
    });
    const filesToCheck = paths.length === 0 ? trackedFilesInDefaultScope() : paths;

    const forbiddenSynonyms = parseForbiddenSynonyms(readFileSync(glossaryPath, "utf8"));
    if (forbiddenSynonyms.length === 0) {
      throw new Error(
        `${glossaryPath} has no words under "${forbiddenTableHeading.replace(/^#+ /, "")}". Check that the heading and the columns "Use" and "Do not use" still exist.`,
      );
    }
    const lines = filesToCheck.flatMap((file) =>
      checkSte(toCheckedText(file, readFileSync(file, "utf8")), forbiddenSynonyms).map(
        (finding) => `${file}:${finding.line}: ${finding.rule}: ${finding.message}`,
      ),
    );
    if (lines.length > 0) process.stdout.write(`${lines.join("\n")}\n`);
    return lines.length > 0 ? 1 : 0;
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main(process.argv.slice(2));
}
