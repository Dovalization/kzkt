import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import process from "node:process";

/**
 * Which checks a pull request runs, from the files that it changes. A test reaches the code it
 * covers through an import, so the unit tests and the stories run as `vitest related` on the
 * changed code. A change that no import reaches (a stylesheet, registry YAML, the lockfile, a
 * config, a workflow) runs the whole of each suite. The journeys drive the running app and import
 * nothing of it, so any change that can reach the app runs them.
 *
 * Some tests read the repository from the disk, which no import shows. A test that scans the tree
 * (`git ls-files`, or a recursive `readdirSync`) runs for every pull request. A test or a helper
 * that names a changed file, its file name or its folder runs when that file changes, so a change
 * of `MODEL.md` alone still runs the tests that read their figures from it. A data file that only
 * such readers read runs only them.
 */

export type ChangeKind = "added" | "modified" | "deleted";

export interface ChangedFile {
  readonly path: string;
  readonly kind: ChangeKind;
}

export type SuiteScope = "none" | "related" | "all";

export interface CheckSelection {
  readonly isProseOnly: boolean;
  readonly unit: SuiteScope;
  readonly stories: SuiteScope;
  readonly journeys: "none" | "all";
  readonly build: boolean;
  /** The changed code that the related stories start from. */
  readonly relatedFiles: readonly string[];
  /** The changed code, and the tests and helpers that read the disk, that the related unit tests start from. */
  readonly unitRelatedFiles: readonly string[];
}

const CODE = /\.(ts|tsx|mts)$/;
const PROSE = /\.md$/;
const TEST_SETUP = /^tests\/setup[^/]*\.ts$/;
const SCANS_THE_TREE = /ls-files|readdirSync\([^;]*recursive: true/;
/**
 * Data files that only the tests and scripts that name their path read. A file joins once its
 * readers are checked: a reader that builds the path from parts is one the name search misses.
 */
const READ_BY_NAMED_READERS = new Set(["scripts/check-code-style.legacy.json"]);

const isProse = (path: string): boolean => PROSE.test(path) || path.startsWith("docs/");
const isStoryConfig = (path: string): boolean => path.startsWith(".storybook/");
const isStory = (path: string): boolean => path.startsWith("src/stories/") || isStoryConfig(path);
const isJourney = (path: string): boolean =>
  path.startsWith("tests/journeys/") || path === "playwright.config.ts";
const isUnitTest = (path: string): boolean =>
  path.startsWith("tests/") && !isJourney(path) && CODE.test(path);
/** A config at the root, a test setup file, or a file that is not code: no import reaches it. */
const isReachedByNoImport = (path: string): boolean =>
  !isProse(path) &&
  !READ_BY_NAMED_READERS.has(path) &&
  (!CODE.test(path) || !path.includes("/") || TEST_SETUP.test(path));
/** A change that the running app can show: anything but prose, tests and stories. */
const canReachTheApp = (path: string): boolean =>
  !isProse(path) &&
  !isUnitTest(path) &&
  !isStory(path) &&
  !isJourney(path) &&
  !READ_BY_NAMED_READERS.has(path);

const toFileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
const toFolder = (path: string): string => path.slice(0, Math.max(path.lastIndexOf("/"), 0));

/** The tests and helpers that read a changed file from the disk, or that read the whole tree. */
export const findDiskReaders = (
  paths: readonly string[],
  testSources: ReadonlyMap<string, string>,
): string[] => {
  const names = paths.flatMap((path) => {
    const folder = toFolder(path);
    return folder.includes("/") ? [path, toFileName(path), folder] : [path, toFileName(path)];
  });
  return [...testSources]
    .filter(
      ([, source]) => SCANS_THE_TREE.test(source) || names.some((name) => source.includes(name)),
    )
    .map(([path]) => path);
};

export const selectChecks = (
  changes: readonly ChangedFile[],
  testSources: ReadonlyMap<string, string> = new Map(),
): CheckSelection => {
  const paths = changes.map((change) => change.path);
  const isProseOnly = paths.length > 0 && paths.every(isProse);
  const isUnitWhole = paths.some((path) => isReachedByNoImport(path) && !isStory(path));
  const isStoriesWhole = isUnitWhole || paths.some(isStoryConfig);
  const relatedFiles = changes
    .filter((change) => change.kind !== "deleted" && CODE.test(change.path))
    .map((change) => change.path)
    .filter((path) => !isJourney(path) && !isReachedByNoImport(path));
  const unitRelatedFiles = [
    ...new Set([
      ...relatedFiles,
      ...findDiskReaders(
        paths.filter((path) => !isJourney(path)),
        testSources,
      ),
    ]),
  ];
  const toScope = (isWhole: boolean, files: readonly string[]): SuiteScope =>
    isWhole ? "all" : files.length > 0 ? "related" : "none";
  const reachesTheApp = paths.some(canReachTheApp);

  return {
    isProseOnly,
    unit: toScope(isUnitWhole, unitRelatedFiles),
    stories: toScope(isStoriesWhole, relatedFiles),
    journeys: reachesTheApp || paths.some(isJourney) ? "all" : "none",
    build: reachesTheApp,
    relatedFiles,
    unitRelatedFiles,
  };
};

const KIND_OF_STATUS: Record<string, ChangeKind> = { A: "added", M: "modified", D: "deleted" };

/** `git diff --name-status` lines. A rename is a deletion of the old path and an addition of the new. */
export const parseNameStatus = (output: string): ChangedFile[] =>
  output
    .split("\n")
    .filter((line) => line.trim() !== "")
    .flatMap((line): ChangedFile[] => {
      const [status = "", firstPath = "", secondPath] = line.split("\t");
      if (status.startsWith("R") && secondPath !== undefined) {
        return [
          { path: firstPath, kind: "deleted" },
          { path: secondPath, kind: "added" },
        ];
      }
      return [{ path: firstPath, kind: KIND_OF_STATUS[status.charAt(0)] ?? "modified" }];
    });

const formatOutputs = (selection: CheckSelection): string =>
  [
    `prose-only=${String(selection.isProseOnly)}`,
    `unit=${selection.unit}`,
    `stories=${selection.stories}`,
    `journeys=${selection.journeys}`,
    `build=${String(selection.build)}`,
    `related-files=${selection.relatedFiles.join(" ")}`,
    `unit-related-files=${selection.unitRelatedFiles.join(" ")}`,
  ].join("\n");

const main = (): void => {
  const [base] = process.argv.slice(2);
  if (base === undefined) throw new Error("usage: select-checks <base ref>");
  const nameStatus = execFileSync("git", ["diff", "--name-status", `${base}...HEAD`], {
    encoding: "utf8",
  });
  const testFiles = execFileSync(
    "git",
    ["ls-files", "--", "tests/*.ts", "tests/*.tsx", "scripts/*.ts", ":!tests/journeys/"],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter((path) => path !== "");
  const testSources = new Map(testFiles.map((path) => [path, readFileSync(path, "utf8")]));
  const outputs = formatOutputs(selectChecks(parseNameStatus(nameStatus), testSources));
  console.log(outputs);
  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile) appendFileSync(outputFile, `${outputs}\n`);
};

if (import.meta.url === `file://${process.argv[1]}`) main();
