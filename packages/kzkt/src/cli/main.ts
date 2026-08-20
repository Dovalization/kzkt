import { claimsToBeADesign, DESIGN_FILE_NAME, discoverDesigns } from "kzkt/design/format/discover";
import {
  fromDesignDocument,
  toDesignDocument,
  toLayoutDocument,
} from "kzkt/design/format/document";
import { FormatError } from "kzkt/design/format/errors";
import {
  parseDesignText,
  parseLayoutText,
  toDesignText,
  toLayoutText,
} from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES, RULES_VERSION } from "kzkt/registry/loader";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parse as parseYaml } from "yaml";

import { checkDesign, ConfiguredProfileMissing } from "./check";
import { CliConfig, CONFIG_FILE, type FailOn } from "./config";
import { formatReport, type ReportFormat, reportFrom } from "./reporters";

import type { DesignSource } from "./check";
import type { PositionMap } from "kzkt/design/format/positions";
import type { Severity } from "kzkt/registry/rule";

/**
 * The shell around the engine — the half that is allowed to touch a disk.
 *
 * `packages/kzkt/src/**` is fenced against `node:*`, which was decided so the
 * registry could be bundled rather than served and pays out here as layering
 * nobody had to design: the engine CANNOT read a file, so the split between it
 * and its command line is structural rather than a convention. `cli/` is the
 * one exemption, and it is exempt because reading files is its whole job.
 *
 * **The exit codes are the interface.** A gate that cannot distinguish "your
 * design is wrong" from "this tool is too old to read your design" tells its
 * reader the wrong thing, and the second is exactly what a colleague upgrading
 * first produces.
 */

/** Nothing at or above the threshold. */
const OK = 0;
/** The user's file is the problem: findings, a parse failure, a broken design. */
const FOUND = 1;
/** The tool could not do its job: bad flags, unreadable path, a newer format. */
const UNUSABLE = 2;

const VERSION = "0.1.0";

const USAGE = `kzkt ${VERSION}

  kzkt check [paths…]   Solve every design found and report what the rules say
  kzkt fmt [paths…]     Rewrite designs in canonical form
  kzkt version          Print the engine, registry and rules versions

Options
  --format human|sarif|github   Default: github under GITHUB_ACTIONS, human otherwise
  --fail-on error|warn|never    Default: error, or kzkt.config.yaml
  --check                       fmt only: report what would change, write nothing
`;

interface Args {
  command: string | undefined;
  paths: string[];
  flags: Map<string, string | true>;
}

const parseArgs = (argv: readonly string[]): Args => {
  const [command, ...rest] = argv;
  const paths: string[] = [];
  const flags = new Map<string, string | true>();

  rest.forEach((token, index) => {
    if (!token.startsWith("--")) {
      // A value already consumed by the flag before it.
      const previous = rest[index - 1];
      if (
        previous?.startsWith("--") &&
        previous.includes("=") === false &&
        previous !== "--check"
      ) {
        return;
      }
      paths.push(token);
      return;
    }
    const [name, inline] = token.slice(2).split("=", 2);
    if (name === undefined) return;
    flags.set(name, inline ?? rest[index + 1] ?? true);
  });

  return { command, paths, flags };
};

// ── the disk ──

const IGNORED_DIRECTORIES = new Set(["node_modules", ".git", ".next", "dist", "build"]);

/** Every `design.yaml` under a root, as paths relative to it. */
const candidatePaths = (root: string, within = ""): string[] => {
  const here = join(root, within);
  return readdirSync(here, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      return IGNORED_DIRECTORIES.has(entry.name)
        ? []
        : candidatePaths(root, join(within, entry.name));
    }
    return entry.name === DESIGN_FILE_NAME ? [join(within, entry.name)] : [];
  });
};

const readIfPresent = (path: string): string | undefined => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
};

const sourcesUnder = (root: string): DesignSource[] => {
  const candidates = candidatePaths(root).map((path) => ({
    path,
    text: readFileSync(join(root, path), "utf8"),
  }));

  return discoverDesigns(candidates).map((design) => ({
    design,
    designText: candidates.find((each) => each.path === design.designPath)?.text ?? "",
    layoutText: readIfPresent(join(root, design.layoutPath)),
    workloadText: readIfPresent(join(root, design.workloadPath)),
  }));
};

/**
 * A path may be a directory to walk or a single `design.yaml`. Both are what a
 * CI step actually writes, and refusing the second would make the tool awkward
 * in exactly the case somebody is debugging one file.
 */
const sourcesFor = (root: string, paths: readonly string[]): DesignSource[] => {
  if (paths.length === 0) return sourcesUnder(root);

  return paths.flatMap((each) => {
    const absolute = resolve(root, each);
    if (statSync(absolute).isDirectory()) {
      return sourcesUnder(absolute).map((source) => ({
        ...source,
        design: {
          ...source.design,
          designPath: relative(root, join(absolute, source.design.designPath)),
        },
      }));
    }

    const text = readFileSync(absolute, "utf8");
    if (!claimsToBeADesign(text)) return [];
    const [discovered] = discoverDesigns([{ path: relative(root, absolute), text }]);
    if (discovered === undefined) return [];
    return [
      {
        design: discovered,
        designText: text,
        layoutText: readIfPresent(join(root, discovered.layoutPath)),
        workloadText: readIfPresent(join(root, discovered.workloadPath)),
      },
    ];
  });
};

const loadConfig = (root: string): CliConfig => {
  const text = readIfPresent(join(root, CONFIG_FILE));
  if (text === undefined) return {};
  return CliConfig.parse(parseYaml(text) ?? {});
};

// ── commands ──

const BLOCKS_AT: Record<FailOn, ReadonlySet<Severity>> = {
  error: new Set<Severity>(["error"]),
  warn: new Set<Severity>(["error", "warn"]),
  never: new Set<Severity>(),
};

const formatFrom = (flags: Args["flags"]): ReportFormat => {
  const asked = flags.get("format");
  if (asked === "sarif" || asked === "github" || asked === "human") return asked;
  if (asked !== undefined) throw new UsageError(`unknown --format \`${String(asked)}\``);
  return process.env["GITHUB_ACTIONS"] === "true" ? "github" : "human";
};

class UsageError extends Error {}

const runCheck = (root: string, args: Args, write: (text: string) => void): number => {
  const config = loadConfig(root);
  const format = formatFrom(args.flags);

  const askedFailOn = args.flags.get("fail-on");
  if (
    askedFailOn !== undefined &&
    askedFailOn !== "error" &&
    askedFailOn !== "warn" &&
    askedFailOn !== "never"
  ) {
    throw new UsageError(`unknown --fail-on \`${String(askedFailOn)}\``);
  }
  const failOn: FailOn = askedFailOn ?? config.failOn ?? "error";

  const ignored = new Set(config.ignore ?? []);
  // A typo'd suppression that appears to work is how a gate stops gating.
  const known = new Set(RULES.map((rule) => rule.id));
  const unknown = [...ignored].filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new UsageError(
      `${CONFIG_FILE} ignores ${unknown.map((id) => `\`${id}\``).join(", ")}, which no rule declares`,
    );
  }

  const sources = sourcesFor(root, args.paths);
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
    });
  });

  const report = reportFrom(outcomes, (path) => positions.get(path), {
    engine: VERSION,
    registry: REGISTRY_VERSION,
    rules: RULES_VERSION,
  });

  write(formatReport(report, format));

  if (outcomes.some((outcome) => outcome.kind === "unsupported")) return UNUSABLE;

  const blocking = BLOCKS_AT[failOn];
  const blocked =
    report.rejected.length > 0 ||
    // Ignored rules are still REPORTED — a team turns the gate on, sees
    // everything, and blocks only on what they agreed to block on.
    report.annotations.some((each) => blocking.has(each.severity) && !ignored.has(each.ruleId));

  return blocked ? FOUND : OK;
};

const runFmt = (root: string, args: Args, write: (text: string) => void): number => {
  const checking = args.flags.get("check") === true || args.flags.get("check") === "true";
  const sources = sourcesFor(root, args.paths);
  const changed: string[] = [];

  sources.forEach((source) => {
    const parsed = parseDesignText(source.designText);
    const layout = source.layoutText === undefined ? undefined : parseLayoutText(source.layoutText);
    const design = fromDesignDocument(parsed.document, layout?.document);

    const files: { path: string; text: string; was: string | undefined }[] = [
      {
        path: source.design.designPath,
        text: toDesignText(toDesignDocument(design)),
        was: source.designText,
      },
    ];
    const layoutDocument = toLayoutDocument(design);
    if (layoutDocument !== undefined) {
      files.push({
        path: source.design.layoutPath,
        text: toLayoutText(layoutDocument),
        was: source.layoutText,
      });
    }

    files.forEach((file) => {
      if (file.text === file.was) return;
      changed.push(file.path);
      if (!checking) writeFileSync(join(root, file.path), file.text, "utf8");
    });
  });

  if (changed.length === 0) {
    write(checking ? "Every design is already in canonical form.\n" : "Nothing to rewrite.\n");
    return OK;
  }

  write(
    `${checking ? "Not in canonical form" : "Rewrote"}:\n${changed.map((path) => `  ${path}`).join("\n")}\n`,
  );
  return checking ? FOUND : OK;
};

export function run(argv: readonly string[], write: (text: string) => void): number {
  const args = parseArgs(argv);
  const root = process.cwd();

  try {
    if (args.command === "check") return runCheck(root, args, write);
    if (args.command === "fmt") return runFmt(root, args, write);
    if (args.command === "version") {
      write(`kzkt ${VERSION}\nregistry ${REGISTRY_VERSION}\nrules ${RULES_VERSION}\n`);
      return OK;
    }
    write(USAGE);
    return args.command === undefined || args.command === "--help" ? OK : UNUSABLE;
  } catch (error) {
    if (error instanceof UsageError || error instanceof ConfiguredProfileMissing) {
      write(`kzkt: ${error.message}\n`);
      return UNUSABLE;
    }
    if (error instanceof FormatError) {
      write(`kzkt: ${error.message}\n`);
      return FOUND;
    }
    write(`kzkt: ${error instanceof Error ? error.message : String(error)}\n`);
    return UNUSABLE;
  }
}
