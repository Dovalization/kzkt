import { withoutRoutes } from "kzkt/design/edge-commands";
import {
  claimsToBeADesign,
  DESIGN_EXTENSION,
  discoverDesigns,
  isDesignPath,
} from "kzkt/design/format/discover";
import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { FormatError } from "kzkt/design/format/errors";
import { parseDesignText, toDesignText, tryParseDesignText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES, RULES_VERSION } from "kzkt/registry/loader";
import { RENAMED_RULE_IDS, RETIRED_RULE_IDS } from "kzkt/registry/renamed-rule-ids";
import { SOLVE_ISSUE_CATALOGUE } from "kzkt/simulation/solver";
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import { readBreakLine } from "./break-line";
import { checkDesign, ConfiguredProfileMissing, solveSource } from "./check";
import {
  type CliConfig,
  CONFIG_FILE,
  ConfigError,
  type FailOn,
  parseConfig,
  readIgnoredRules,
  readRuleLevels,
} from "./config";
import { diffDesigns } from "./diff";
import { type DiffFormat, formatDiff } from "./diff-report";
import { explainText, findExplanation, type IssueText } from "./explain";
import { FILE_ISSUES } from "./file-issues";
import { COMMAND_HELP } from "./help";
import { formatRenameNotice, formatRetiredNotice } from "./ignored-rules";
import { findNearest, formatMistake, formatNoDesignFound } from "./mistakes";
import {
  withoutWorkflowCommands,
  withVisibleControls,
  withVisibleControlsButColours,
} from "./printable";
import { formatGithubUnread, formatReport, type ReportFormat, toReport } from "./reporters";
import { formatSolvedDesign } from "./solve-report";
import { ansi, type Paint, plain } from "./terminal";
import {
  findUnreadDesign,
  formatUnreadDesign,
  formatUnreadInCheck,
  type UnreadDesign,
} from "./unread-design";
import { type FailOnSource, readVerdict } from "./verdict";

import type { DesignSource } from "./check";
import type { Design } from "kzkt/design/design";
import type { DesignDocument } from "kzkt/design/format/document";
import type { PositionMap } from "kzkt/design/format/positions";
import type { ParsedDocument } from "kzkt/design/format/text";

/**
 * The shell around the engine — the half that is allowed to touch a disk.
 *
 * **The exit codes are the interface.** A gate that cannot distinguish "your
 * design is wrong" from "this tool is too old to read your design" tells its
 * user the wrong thing, and the second is exactly what a colleague upgrading
 * first produces.
 */

/** Nothing at or above the threshold. */
const OK = 0;
/** The user's file is the problem: issues, a parse failure, a broken design. */
const FOUND = 1;
/** The tool could not do its job: bad flags, unreadable path, a newer format. */
const TOOL_ERROR = 2;

const VERSION = "0.4.0";

const USAGE = `kzkt ${VERSION}

  kzkt check [paths…]      Solve every design found and report what the rules say
  kzkt diff <base> [paths…] Say what changed, against the same paths under <base>
  kzkt solve [paths…]      Solve every design found and print its figures
  kzkt explain [id]        Say what an issue means; with no id, list them
  kzkt fmt [paths…]        Rewrite designs in canonical form
  kzkt version             Print the engine, registry and rules versions
  kzkt help [command]      Say what a command does

Options
  --format human|sarif|github   check: github under GITHUB_ACTIONS, human otherwise
  --format human|markdown       diff: markdown under GITHUB_ACTIONS, human otherwise
  --fail-on error|warn|never    Default: error, or kzkt.config.yaml
  --check                       fmt only: report what would change, write nothing

diff takes a DIRECTORY holding the base version of the tree, not a ref, so it
needs no git of its own. In CI: git worktree add ../base origin/$BASE_REF
It never fails a build — check is the command with a verdict.

solve prints text for people, at the workload each design declares, and its
layout can change between versions. A program reads check --format sarif.
`;

interface Args {
  command: string | undefined;
  paths: string[];
  flags: Map<string, string | true>;
}

const FLAGS_WITH_VALUES = new Set(["format", "fail-on"]);

/** Whether a token is a flag whose value is the token after it. */
const takesNextToken = (token: string | undefined): boolean =>
  token !== undefined &&
  token.startsWith("--") &&
  !token.includes("=") &&
  FLAGS_WITH_VALUES.has(token.slice(2));

const parseArgs = (argv: readonly string[]): Args => {
  const [command, ...rest] = argv;
  const paths: string[] = [];
  const flags = new Map<string, string | true>();

  rest.forEach((token, index) => {
    if (!token.startsWith("--")) {
      // A value already consumed by the flag before it.
      if (takesNextToken(rest[index - 1])) return;
      paths.push(token);
      return;
    }
    const [name, inline] = token.slice(2).split("=", 2);
    if (name === undefined) return;
    if (inline !== undefined) {
      flags.set(name, inline);
      return;
    }
    flags.set(name, takesNextToken(token) ? (rest[index + 1] ?? true) : true);
  });

  return { command, paths, flags };
};

/** The flags each command reads. A command refuses every other flag. */
export const DECLARED_FLAGS = new Map<string, readonly string[]>([
  ["check", ["format", "fail-on"]],
  ["diff", ["format"]],
  ["solve", []],
  ["explain", []],
  ["fmt", ["check"]],
  ["version", []],
  ["help", []],
]);

const assertFlagsAreDeclared = (args: Args): void => {
  const declaredFlags = DECLARED_FLAGS.get(args.command ?? "");
  if (declaredFlags === undefined) return;

  const [undeclaredFlag] = [...args.flags.keys()].filter((name) => !declaredFlags.includes(name));
  if (undeclaredFlag === undefined) return;

  const command = String(args.command);
  const nearest = findNearest(undeclaredFlag, declaredFlags);
  const whatHelpSays = declaredFlags.length === 0 ? "says what it does" : "lists its flags";
  throw new UsageError(
    formatMistake({
      problem: `\`kzkt ${command}\` has no flag \`--${undeclaredFlag}\`.`,
      meant: nearest === undefined ? undefined : `--${nearest}`,
      pointer: `kzkt help ${command} ${whatHelpSays}.`,
    }),
  );
};

/** The value of a flag that takes one word of a list, and nothing where the flag is not given. */
const readChoice = <Choice extends string>(
  args: Args,
  flag: string,
  choices: readonly Choice[],
): Choice | undefined => {
  const asked = args.flags.get(flag);
  if (asked === undefined) return undefined;

  const choice = choices.find((each) => each === asked);
  if (choice !== undefined) return choice;

  const isMissing = asked === true || asked === "";
  throw new UsageError(
    formatMistake({
      problem: isMissing ? `--${flag} needs a value.` : `--${flag} does not take \`${asked}\`.`,
      meant: isMissing ? undefined : findNearest(asked, choices),
      pointer: `kzkt help ${String(args.command)} lists its values.`,
    }),
  );
};

// ── the disk ──

const IGNORED_DIRECTORIES = new Set(["node_modules", ".git", ".next", "dist", "build"]);

/** Every `*.design.yaml` under a root, as paths relative to it. */
const readCandidatePaths = (root: string, within = ""): string[] => {
  const here = join(root, within);
  return readdirSync(here, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      return IGNORED_DIRECTORIES.has(entry.name)
        ? []
        : readCandidatePaths(root, join(within, entry.name));
    }
    return isDesignPath(entry.name) ? [join(within, entry.name)] : [];
  });
};

const BYTE_ORDER_MARK = "\uFEFF";

/** Node keeps a byte-order mark, and the mark hides the `schema:` line that makes a file a design. */
const readText = (path: string): string => {
  const text = readFileSync(path, "utf8");
  return text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text;
};

const readIfPresent = (path: string): string | undefined => {
  try {
    return readText(path);
  } catch {
    return undefined;
  }
};

/** The designs of a tree, and each file that looks like one and is not read as one. */
interface DesignFiles {
  sources: DesignSource[];
  unread: UnreadDesign[];
}

const readSourcesUnder = (root: string): DesignFiles => {
  const candidates = readCandidatePaths(root).map((path) => ({
    path,
    text: readText(join(root, path)),
  }));

  return {
    sources: discoverDesigns(candidates).map((design) => ({
      design,
      designText: candidates.find((each) => each.path === design.designPath)?.text ?? "",
    })),
    unread: candidates.flatMap(({ path, text }) => findUnreadDesign(path, text) ?? []),
  };
};

const isWithin = (folder: string, path: string): boolean => {
  const way = relative(folder, path);
  return way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way);
};

/** A path under the start folder whose file is elsewhere. A path that names elsewhere is not one. */
const isLedOutside = (root: string, path: string): boolean => {
  const folder = realpathSync(root);
  const named = resolve(folder, path);
  return isWithin(folder, named) && !isWithin(folder, realpathSync(named));
};

/** One path as it was given: a folder, or a file. */
const readPath = (root: string, path: string): DesignFiles => {
  const absolute = resolve(root, path);
  if (statSync(absolute).isDirectory()) {
    const toPathFromRoot = (within: string) => relative(root, join(absolute, within));
    const { sources, unread } = readSourcesUnder(absolute);
    return {
      sources: sources.map((source) => ({
        ...source,
        design: { ...source.design, designPath: toPathFromRoot(source.design.designPath) },
      })),
      unread: unread.map((file) => ({ ...file, path: toPathFromRoot(file.path) })),
    };
  }

  const text = readText(absolute);
  const file = relative(root, absolute);
  const unread = findUnreadDesign(file, text);
  if (!claimsToBeADesign(text)) return { sources: [], unread: unread ? [unread] : [] };
  const sources = discoverDesigns([{ path: file, text }]).map((design) => ({
    design,
    designText: text,
  }));
  return { sources, unread: [] };
};

const readDesignFiles = (root: string, paths: readonly string[]): DesignFiles => {
  if (paths.length === 0) return readSourcesUnder(root);

  const read = paths.map((path) => readPath(root, path));
  return {
    sources: read.flatMap(({ sources }) => sources),
    unread: read.flatMap(({ unread }) => unread),
  };
};

/** A change can add or remove a folder, so a path that one tree of a diff lacks holds no design. */
const readDiffFiles = (root: string, paths: readonly string[]): DesignFiles => {
  if (paths.length === 0) return readSourcesUnder(root);

  const presentPaths = paths.filter((path) => existsSync(resolve(root, path)));
  return presentPaths.length === 0
    ? { sources: [], unread: [] }
    : readDesignFiles(root, presentPaths);
};

const loadConfig = (root: string): CliConfig => {
  const text = readIfPresent(join(root, CONFIG_FILE));
  return text === undefined ? {} : parseConfig(text);
};

// ── commands ──

/** On stderr, so that stdout stays a report that a program can parse. */
const writeUnreadNotes = (
  unread: readonly UnreadDesign[],
  writeError: (text: string) => void,
  describe: (file: UnreadDesign) => string = formatUnreadDesign,
): void => {
  for (const file of unread) writeError(`kzkt: ${describe(file)}\n`);
};

const formatNoDesignIn = (root: string, paths: readonly string[], command: string): string =>
  formatNoDesignFound({
    paths,
    folders: [root],
    skippedFolders: [...IGNORED_DIRECTORIES],
    command,
  });

const toFormat = (args: Args): ReportFormat =>
  readChoice(args, "format", ["human", "sarif", "github"]) ??
  (process.env["GITHUB_ACTIONS"] === "true" ? "github" : "human");

class UsageError extends Error {}

const readFailOnSource = (asked: FailOn | undefined, config: CliConfig): FailOnSource => {
  if (asked !== undefined) return "flag";
  return config.failOn === undefined ? "default" : "config";
};

const runCheck = (
  root: string,
  args: Args,
  write: (text: string) => void,
  writeReport: (text: string) => void,
  writeError: (text: string) => void,
  paint: Paint,
): number => {
  const config = loadConfig(root);
  const format = toFormat(args);
  const askedFailOn = readChoice(args, "fail-on", ["error", "warn", "never"]);
  const failOn: FailOn = askedFailOn ?? config.failOn ?? "error";

  const { ruleIds: ignored, notices } = readIgnoredRules(config);
  const ruleLevels = readRuleLevels(config);
  // On stderr, so stdout stays a report that a program can parse in every format.
  for (const notice of [...notices, ...ruleLevels.notices]) {
    writeError(`kzkt: ${CONFIG_FILE}: ${notice}\n`);
  }

  const { sources, unread } = readDesignFiles(root, args.paths);
  writeUnreadNotes(unread, writeError, (file) => formatUnreadInCheck(file, VERSION));
  if (format === "github") writeReport(formatGithubUnread(unread, VERSION));
  if (sources.length === 0) {
    writeError(`kzkt: no ${formatNoDesignIn(root, args.paths, "kzkt check")}\n`);
    return TOOL_ERROR;
  }
  const positions = new Map<string, PositionMap | undefined>();

  const outcomes = sources.map((source) => {
    try {
      positions.set(source.design.designPath, parseDesignText(source.designText).positions);
    } catch {
      // Reported by `checkDesign` itself; an annotation simply has no line.
    }
    return checkDesign(source, {
      components: COMPONENT_REGISTRY,
      rules: RULES,
      gateProfiles: config.gateProfiles,
      ignoredRules: ignored,
      version: VERSION,
    });
  });

  const report = toReport(
    outcomes,
    (path) => positions.get(path),
    { engine: VERSION, registry: REGISTRY_VERSION, rules: RULES_VERSION },
    { levels: ruleLevels.levels, ignoredRules: ignored },
  );

  const verdict = readVerdict({
    report,
    failOn,
    failOnSource: readFailOnSource(askedFailOn, config),
    unreadCount: unread.length,
    unsupportedCount: outcomes.filter((outcome) => outcome.kind === "unsupported").length,
  });

  const writeInFormat = format === "human" ? write : writeReport;
  writeInFormat(formatReport(report, format, paint, verdict.line));

  if (outcomes.some((outcome) => outcome.kind === "unsupported")) return TOOL_ERROR;
  return verdict.isFailing ? FOUND : OK;
};

const toDiffFormat = (args: Args): DiffFormat =>
  readChoice(args, "format", ["human", "markdown"]) ??
  (process.env["GITHUB_ACTIONS"] === "true" ? "markdown" : "human");

/** A comment on a pull request names no folder: the folders of a runner say nothing to its reader. */
const formatNoDesignToCompare = (
  format: DiffFormat,
  folders: readonly string[],
  paths: readonly string[],
  baseRoot: string,
): string => {
  if (format === "markdown") {
    const whatIsRead = `files that end in \`${DESIGN_EXTENSION}\` and have a \`schema:\` line`;
    return `### KZKT\n\nNo design found. kzkt reads the ${whatIsRead}.\n`;
  }
  const notFound = formatNoDesignFound({
    paths,
    folders,
    skippedFolders: [...IGNORED_DIRECTORIES],
    command: `kzkt diff ${baseRoot}`,
  });
  return `No ${notFound}\n`;
};

/**
 * What a change did, against the same paths under a base directory.
 *
 * **A directory rather than a ref**, which is what keeps git out of a package
 * fenced against `node:*` everywhere but here. `git worktree add` is one line in
 * a workflow and the same line under GitLab CI; teaching this command to resolve
 * a ref would be a second implementation of something the caller already has.
 *
 * **It returns OK unless it could not run.** A comparison has no verdict —
 * `check` is the command that fails a build, and this one exists to be readable
 * on a pull request that passed.
 */
const runDiff = (root: string, args: Args, write: (text: string) => void, paint: Paint): number => {
  const [baseRoot, ...paths] = args.paths;
  if (baseRoot === undefined) {
    throw new UsageError("diff needs a base directory: `kzkt diff <base> [paths…]`");
  }

  const base = resolve(root, baseRoot);
  if (!statSync(base).isDirectory()) {
    throw new UsageError(`\`${baseRoot}\` is not a directory`);
  }

  const [unknownPath] = paths.filter(
    (path) => !existsSync(resolve(base, path)) && !existsSync(resolve(root, path)),
  );
  if (unknownPath !== undefined) throw new UsageError(`neither tree has \`${unknownPath}\``);

  const format = toDiffFormat(args);
  const config = loadConfig(root);
  const options = {
    components: COMPONENT_REGISTRY,
    rules: RULES,
    gateProfiles: config.gateProfiles,
  };

  // The same paths on both sides, so `kzkt diff ../base kzkt` means "compare the
  // designs under `kzkt` with the ones at the same places over there".
  const { sources: baseSources, unread: unreadOfBase } = readDiffFiles(base, paths);
  const { sources, unread } = readDiffFiles(root, paths);
  const hasNothing = baseSources.length === 0 && sources.length === 0 && unread.length === 0;
  if (hasNothing) {
    write(formatNoDesignToCompare(format, [root, base], paths, baseRoot));
    return OK;
  }
  const result = diffDesigns(baseSources, sources, options, unread, unreadOfBase);
  write(formatDiff(result, format, paint));

  return OK;
};

/**
 * The figures of each design, at the workload it declares.
 *
 * **It returns OK for every design that reads.** Like `diff`, it has no
 * verdict: a saturated node is a figure here and an issue in `check`. A file
 * that does not read is the user's to fix, and one too new is this build's.
 */
const runSolve = (
  root: string,
  args: Args,
  write: (text: string) => void,
  writeError: (text: string) => void,
  paint: Paint,
): number => {
  const { sources, unread } = readDesignFiles(root, args.paths);
  writeUnreadNotes(unread, writeError);
  if (sources.length === 0) {
    write(`No ${formatNoDesignIn(root, args.paths, "kzkt solve")}\n`);
    return OK;
  }

  const options = { components: COMPONENT_REGISTRY, rules: RULES };
  const outcomes = sources.map((source) => ({
    path: source.design.designPath,
    solved: solveSource(source, options),
  }));

  outcomes.forEach(({ path, solved }) => {
    write(
      solved.kind === "solved"
        ? `${formatSolvedDesign(
            { path, ...solved },
            COMPONENT_REGISTRY,
            paint,
            readBreakLine({ path, ...solved }, COMPONENT_REGISTRY, REGISTRY_VERSION),
          )}\n`
        : `${path} — not solved: ${solved.reason}\n\n`,
    );
  });
  write(
    `${paint(`kzkt ${VERSION}  registry ${REGISTRY_VERSION}  rules ${RULES_VERSION}`, "dim")}\n`,
  );

  if (outcomes.some(({ solved }) => solved.kind === "unsupported")) return TOOL_ERROR;
  return outcomes.some(({ solved }) => solved.kind === "rejected") ? FOUND : OK;
};

/**
 * The design without routes that name no edge. Only the formatter removes them: a reader
 * keeps them, so a save never carries a change nobody made. FORMAT §6.1.
 */
const withoutStrayRoutes = (design: Design): Design => {
  const edgeIds = new Set(design.edges.map((edge) => edge.id));
  const strayEdgeIds = Object.keys(design.routes ?? {}).filter((edgeId) => !edgeIds.has(edgeId));
  return withoutRoutes(design, new Set(strayEdgeIds));
};

/**
 * A migrated file says which build wrote it and which line it came from (FORMAT §8.4). Only the
 * formatter stamps them: the app's save is a fresh write of current content (§5.2).
 */
const withConversionStamp = (document: DesignDocument, fromSchemaLine: string): DesignDocument => ({
  ...document,
  meta: { ...document.meta, writtenBy: `kzkt@${VERSION}`, migratedFrom: fromSchemaLine },
});

/** `fmt` changes the form of a file and not its record: a stamp that the file holds stays. */
const withFileStamp = (document: DesignDocument, file: DesignDocument): DesignDocument => {
  const writtenBy = file.meta?.writtenBy;
  const migratedFrom = file.meta?.migratedFrom;
  if (writtenBy === undefined && migratedFrom === undefined) return document;
  return {
    ...document,
    meta: {
      ...document.meta,
      ...(writtenBy === undefined ? {} : { writtenBy }),
      ...(migratedFrom === undefined ? {} : { migratedFrom }),
    },
  };
};

/** The path, the line it came from, and each entry of `ignore` that the rewrite takes out. */
const describeRewrite = (
  designPath: string,
  parsed: ParsedDocument<DesignDocument>,
  /** "is removed", or what a check says of a file that it does not write. */
  fate: string,
): string => {
  const origin =
    parsed.migratedFromSchemaLine === undefined ? "" : ` (from ${parsed.migratedFromSchemaLine})`;
  const removed = parsed.slips
    .filter(({ kind }) => kind === "refused-entry")
    .map(({ keyPath, written }) => {
      const line = parsed.positions?.get(`ignore[${keyPath[1] ?? ""}]`)?.line;
      const where = line === undefined ? "" : `line ${line.toString()}: `;
      return `\n    ${where}an entry of \`ignore\` with \`${written}\`, which switches nothing off, ${fate}`;
    });
  return `  ${designPath}${origin}${removed.join("")}`;
};

const LINK_LEADS_OUTSIDE =
  "a symbolic link leads out of the folder that kzkt started in, so the file is not written";

const runFmt = (
  root: string,
  args: Args,
  write: (text: string) => void,
  writeError: (text: string) => void,
): number => {
  const isCheckOnly = args.flags.get("check") === true || args.flags.get("check") === "true";
  const { sources, unread } = readDesignFiles(root, args.paths);
  writeUnreadNotes(unread, writeError);
  const changed: string[] = [];
  const refused: string[] = [];

  sources.forEach((source) => {
    const read = tryParseDesignText(source.designText);
    if (read.kind === "unreadable") {
      refused.push(`  ${source.design.designPath}: ${read.reason}`);
      return;
    }

    // The workload is carried back through explicitly. `fromDesignDocument`
    // leaves it behind by design — invariant 4 — so a rewrite that forgot to
    // pass it would silently delete somebody's traffic and call it formatting.
    const design = withoutStrayRoutes(fromDesignDocument(read.document));
    const document = toDesignDocument(design, toWorkload(read.document));
    const stamped =
      read.migratedFromSchemaLine === undefined
        ? withFileStamp(document, read.document)
        : withConversionStamp(document, read.migratedFromSchemaLine);
    const formatted = toDesignText(stamped);

    // The file as it is on the disk: a byte-order mark is not canonical form (FORMAT §4.1).
    const path = join(root, source.design.designPath);
    if (formatted === readFileSync(path, "utf8")) return;
    if (!isCheckOnly && isLedOutside(root, source.design.designPath)) {
      refused.push(`  ${source.design.designPath}: ${LINK_LEADS_OUTSIDE}`);
      return;
    }
    const fate = isCheckOnly ? "would be removed" : "is removed";
    changed.push(describeRewrite(source.design.designPath, read, fate));
    if (!isCheckOnly) writeFileSync(path, formatted, "utf8");
  });

  const heading = isCheckOnly ? "Not in canonical form" : "Rewrote";
  const changedReport = changed.length === 0 ? "" : `${heading}:\n${changed.join("\n")}\n`;
  const refusedReport = refused.length === 0 ? "" : `Refused:\n${refused.join("\n")}\n`;
  const isAllCanonical = changed.length === 0 && refused.length === 0;
  const nothingReport = isCheckOnly
    ? "Every design is already in canonical form.\n"
    : "Nothing to rewrite.\n";
  write(isAllCanonical ? nothingReport : `${changedReport}${refusedReport}`);

  if (refused.length > 0) return FOUND;
  return isCheckOnly && changed.length > 0 ? FOUND : OK;
};

const readExplanationFor = (words: string, issues: readonly IssueText[], paint: Paint): string => {
  const answer = findExplanation(words, RULES, issues, paint, VERSION);
  if (answer.kind === "text") return answer.text;

  const { nearestId } = answer;
  throw new UsageError(
    formatMistake({
      problem: `no issue matches \`${words}\`.`,
      meant: nearestId === undefined ? undefined : `kzkt explain ${nearestId}`,
      pointer: "kzkt explain lists the issues.",
    }),
  );
};

const writeUnknownCommand = (command: string, writeError: (text: string) => void): number => {
  const nearest = findNearest(command, [...DECLARED_FLAGS.keys()]);
  const mistake = formatMistake({
    problem: `there is no command \`${command}\`.`,
    meant: nearest === undefined ? undefined : `kzkt ${nearest}`,
    pointer: "kzkt help lists the commands.",
  });
  writeError(`kzkt: ${mistake}\n`);
  return TOOL_ERROR;
};

/** What the caller knows about where the text goes. Plain unless it says otherwise. */
export interface RunOptions {
  /** A terminal that takes colour: `entry.ts` decides, so every test sees plain text. */
  isColour?: boolean;
  /** Where errors go, and each notice that is not part of the report. Nowhere unless given. */
  writeError?: (text: string) => void;
}

export function run(
  argv: readonly string[],
  write: (text: string) => void,
  { isColour = false, writeError = () => undefined }: RunOptions = {},
): number {
  if (argv.includes("--help") || argv.includes("-h")) {
    const [first, second] = argv.filter((token) => !token.startsWith("-"));
    const askedAbout = first === "help" ? (second ?? first) : first;
    write(COMMAND_HELP.get(askedAbout ?? "") ?? USAGE);
    return OK;
  }

  const args = parseArgs(argv.includes("--version") ? ["version"] : argv);
  const root = process.cwd();
  const paint = isColour ? ansi : plain;
  // All that can hold text of a file goes out through these. A GitHub or a SARIF report keeps its
  // line starts: they are its own, and `reporters.ts` puts a file's text on one line there.
  const showControls = isColour ? withVisibleControlsButColours : withVisibleControls;
  const writeReport = (text: string) => write(showControls(text));
  const writeSafe = (text: string) => write(withoutWorkflowCommands(showControls(text)));
  const writeSafeError = (text: string) => writeError(withoutWorkflowCommands(showControls(text)));

  try {
    assertFlagsAreDeclared(args);
    if (args.command === "check") {
      return runCheck(root, args, writeSafe, writeReport, writeSafeError, paint);
    }
    if (args.command === "diff") return runDiff(root, args, writeSafe, paint);
    if (args.command === "solve") return runSolve(root, args, writeSafe, writeSafeError, paint);
    if (args.command === "explain") {
      // A title has spaces, and a person types it without quotation marks.
      const typed = args.paths.join(" ");
      const askedId = typed === "" ? undefined : typed;
      if (askedId !== undefined && RETIRED_RULE_IDS.has(askedId)) {
        write(`${formatRetiredNotice(askedId)}\n`);
        return OK;
      }
      const renamedTo = askedId === undefined ? undefined : RENAMED_RULE_IDS[askedId];
      if (askedId !== undefined && renamedTo !== undefined) {
        writeSafeError(`kzkt: ${formatRenameNotice(askedId, renamedTo)}\n`);
      }
      const id = renamedTo ?? askedId;
      const issues = [...SOLVE_ISSUE_CATALOGUE, ...FILE_ISSUES];
      const text = explainText(id, RULES, issues, paint, VERSION);
      if (text !== undefined) {
        write(text);
        return OK;
      }
      write(readExplanationFor(String(id), issues, paint));
      return OK;
    }
    if (args.command === "fmt") return runFmt(root, args, writeSafe, writeSafeError);
    if (args.command === "version") {
      write(`kzkt ${VERSION}\nregistry ${REGISTRY_VERSION}\nrules ${RULES_VERSION}\n`);
      return OK;
    }
    if (args.command === "help") {
      const [askedAbout] = args.paths;
      const help = askedAbout === undefined ? USAGE : COMMAND_HELP.get(askedAbout);
      if (help === undefined) return writeUnknownCommand(String(askedAbout), writeSafeError);
      write(help);
      return OK;
    }
    if (args.command === undefined) {
      write(USAGE);
      return OK;
    }
    return writeUnknownCommand(args.command, writeSafeError);
  } catch (error) {
    const isRefusal = error instanceof UsageError || error instanceof ConfigError;
    if (isRefusal || error instanceof ConfiguredProfileMissing) {
      writeSafeError(`kzkt: ${error.message}\n`);
      return TOOL_ERROR;
    }
    if (error instanceof FormatError) {
      writeSafeError(`kzkt: ${error.message}\n`);
      return FOUND;
    }
    writeSafeError(`kzkt: ${error instanceof Error ? error.message : String(error)}\n`);
    return TOOL_ERROR;
  }
}
