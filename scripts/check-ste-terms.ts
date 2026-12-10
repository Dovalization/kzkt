import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";

/**
 * The checks of `docs/reference/STE-TERMS.md` that a script can make without a word list:
 * its forbidden-synonyms table, the Latin abbreviations of rule KZ-5, and the heading word cap.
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

export function parseForbiddenSynonyms(termsMarkdown: string): ForbiddenSynonym[] {
  const rows = termsMarkdown.split("\n").filter((line) => line.trim().startsWith("|"));
  const headerIndex = rows.findIndex((row) => {
    const [first, second] = tableCells(row);
    return first?.toLowerCase() === "use" && second?.toLowerCase() === "do not use";
  });
  if (headerIndex === -1) return [];

  const bodyRows = rows.slice(headerIndex + 2);
  return bodyRows.flatMap((row) => {
    const [use = "", doNotUse = ""] = tableCells(row);
    return doNotUse
      .split(",")
      .map(unquote)
      .filter((forbidden) => forbidden !== "")
      .map((forbidden) => ({ use: unquote(use), forbidden }));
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

/** The records keep the words they were written with, so the default scope leaves them out. */
export function isInDefaultScope(trackedPath: string): boolean {
  return (
    trackedPath.endsWith(".md") && !recordFolders.some((folder) => trackedPath.startsWith(folder))
  );
}

function trackedFilesInDefaultScope(): string[] {
  return execFileSync("git", ["ls-files"], { encoding: "utf8" })
    .split("\n")
    .filter(isInDefaultScope);
}

interface Options {
  readonly termsPath: string;
  readonly paths: readonly string[];
}

function parseArguments(argumentsList: readonly string[], options: Options): Options {
  const [argument, ...rest] = argumentsList;
  if (argument === undefined) return options;
  if (argument === "--terms") {
    const [termsPath, ...afterTerms] = rest;
    if (termsPath === undefined) throw new Error("`--terms` needs a file.");
    return parseArguments(afterTerms, { ...options, termsPath });
  }
  if (argument.startsWith("-")) throw new Error(`Unknown option \`${argument}\`.`);
  return parseArguments(rest, { ...options, paths: [...options.paths, argument] });
}

function main(): number {
  try {
    const { termsPath, paths } = parseArguments(process.argv.slice(2), {
      termsPath: "docs/reference/STE-TERMS.md",
      paths: [],
    });
    const filesToCheck = paths.length === 0 ? trackedFilesInDefaultScope() : paths;

    const forbiddenSynonyms = parseForbiddenSynonyms(readFileSync(termsPath, "utf8"));
    const lines = filesToCheck.flatMap((file) =>
      checkSte(readFileSync(file, "utf8"), forbiddenSynonyms).map(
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
  process.exitCode = main();
}
