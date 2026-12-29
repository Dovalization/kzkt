import { fromDesignDocument, readIgnoreValue, toWorkload } from "kzkt/design/format/document";
import { UnsupportedVersionError } from "kzkt/design/format/errors";
import { parseDesignText } from "kzkt/design/format/text";
import { findIntegrityProblems } from "kzkt/design/integrity";
import { REGISTRY_VERSION } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectSplitIssues, type SplitIssues } from "kzkt/simulation/rules/issues-pipeline";
import { solveWithRetryStorm } from "kzkt/simulation/solver";

import { getNodeDisplayName } from "../design/display-name";
import { resolveDesignIgnores } from "./design-ignores";
import { buildStricterFinder, type FindStricter, isOnlyReported } from "./stricter";

import type { Design, IgnoreEntry } from "kzkt/design/design";
import type { DiscoveredDesign } from "kzkt/design/format/discover";
import type { FileSlip } from "kzkt/design/format/slips";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Rule } from "kzkt/registry/rule";
import type { Issue, SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * One design, read and judged. No I/O — the caller hands the text in.
 */

/** Everything a checker needs that is not on disk. */
export interface CheckOptions {
  components: ReadonlyMap<string, ComponentDefinition>;
  rules: readonly Rule[];
  /** Named profiles to run. Empty runs the workload exactly as declared. */
  gateProfiles?: readonly string[] | undefined;
  /** The rules that the config file switches off. Each stays reported. */
  ignoredRules?: ReadonlySet<string> | undefined;
  /**
   * The version of kzkt that runs. A rule that it made stricter only reports. Absent: no rule is
   * in its first version.
   */
  version?: string | undefined;
}

/** One design file, as text. */
export interface DesignSource {
  design: DiscoveredDesign;
  designText: string;
}

export interface CheckedProfile {
  /** The profile's id, or `undefined` for the workload as declared. */
  profile: string | undefined;
  issues: readonly Issue[];
  /** What the design's `ignore` list switches off. Reported, and never blocking. */
  ignored: readonly Issue[];
  /** What the running version made stricter about a rule at a place. */
  findStricter: FindStricter;
}

export type CheckResult =
  | {
      kind: "checked";
      design: DiscoveredDesign;
      migrated: boolean;
      profiles: CheckedProfile[];
      /** What the report calls a node of this design. */
      getNodeName: (nodeId: string) => string;
      slips: readonly FileSlip[];
      /** What to say about an entry of `ignore` that does nothing or names an old id. */
      ignoreNotes: readonly { text: string; index: number }[];
      /** The rules that the design switches off everywhere, the notes about the file included. */
      wholeIgnores: ReadonlySet<string>;
    }
  /** The file is the problem: it did not parse, or it does not hold together. */
  | { kind: "rejected"; design: DiscoveredDesign; reason: string }
  /** The TOOL is the problem: this build is too old to read the file. */
  | { kind: "unsupported"; design: DiscoveredDesign; reason: string };

/**
 * A design with no `workload:` section is complete and uncheckable, and the
 * format says so: refusing to invent one is FORMAT §1, and inventing
 * one would grade somebody's architecture against a number they did not choose.
 */
const MISSING_WORKLOAD = "no `workload:` section, so there is no traffic to check it against";

/** A profile's overrides applied to the declared workload. */
const withProfile = (workload: WorkloadInput, profileId: string): WorkloadInput | undefined => {
  const profile = workload.profiles?.find((each) => each.id === profileId);
  if (profile === undefined) return undefined;

  const overrides = new Map((profile.requestClasses ?? []).map((each) => [each.id, each] as const));

  return {
    ...workload,
    rps: profile.rps,
    requestClasses: workload.requestClasses.map((requestClass) => {
      const override = overrides.get(requestClass.id);
      if (override === undefined) return requestClass;
      // Only the keys the override actually STATES. A plain spread would put
      // `label: undefined` over a required field, because a partial's absent
      // members are present-and-undefined once it has been parsed.
      const stated = Object.fromEntries(
        Object.entries(override).filter(([, value]) => value !== undefined),
      );
      return { ...requestClass, ...stated, id: requestClass.id };
    }),
  };
};

/** A design file read and held together, or the reason it is neither. */
export type ReadSource =
  | {
      kind: "read";
      design: Design;
      workload: WorkloadInput;
      migrated: boolean;
      slips: readonly FileSlip[];
      /** The list as the file has it, each entry at its index, without the refused ones. */
      writtenIgnores: readonly (IgnoreEntry | undefined)[];
    }
  | { kind: "rejected"; reason: string }
  | { kind: "unsupported"; reason: string };

/** A design read, held together and solved — or the reason it was neither. */
export type SolvedSource =
  | { kind: "solved"; design: Design; workload: WorkloadInput; solution: SolveResult }
  | { kind: "rejected"; reason: string }
  | { kind: "unsupported"; reason: string };

type Refusal = { kind: "rejected"; reason: string } | { kind: "unsupported"; reason: string };

/** What a throw while reading or solving says about the file, or about this build. */
const toRefusal = (error: unknown): Refusal =>
  error instanceof UnsupportedVersionError
    ? { kind: "unsupported", reason: error.message }
    : { kind: "rejected", reason: error instanceof Error ? error.message : String(error) };

/**
 * Text in, one design and its workload out — the steps every reader of a design
 * file shares, in one place so there cannot be two of them.
 *
 * `checkDesign` solves the result once for each profile and asks the rules,
 * `solveSource` solves it once, and `diffDesigns` solves both sides and
 * subtracts. **That is the point.** `tests/cli/check.test.ts` asserts the CLI
 * and the canvas agree on the golden corpus, and a command built on its own
 * parse would sit outside that guarantee — free to drift into reading a file
 * the board would read differently.
 */
export const readSource = (
  source: DesignSource,
  components: ReadonlyMap<string, ComponentDefinition>,
): ReadSource => {
  try {
    const parsed = parseDesignText(source.designText);

    const workload = toWorkload(parsed.document);
    if (workload === undefined) return { kind: "rejected", reason: MISSING_WORKLOAD };

    const design = fromDesignDocument(parsed.document);

    const problems = findIntegrityProblems(design, components);
    const firstProblem = problems[0];
    if (firstProblem !== undefined) {
      const others = problems.length > 1 ? ` (and ${(problems.length - 1).toString()} more)` : "";
      return {
        kind: "rejected",
        reason: `${firstProblem.subject}: ${firstProblem.detail}${others}`,
      };
    }

    return {
      kind: "read",
      design,
      workload,
      migrated: parsed.migratedFromSchemaVersion !== undefined,
      slips: parsed.slips,
      writtenIgnores: (parsed.document.ignore ?? []).map(readIgnoreValue),
    };
  } catch (error) {
    return toRefusal(error);
  }
};

const solveAt = (
  design: Design,
  workload: WorkloadInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): SolveResult =>
  solveWithRetryStorm({ design, workload, registryVersion: REGISTRY_VERSION }, { components });

const getIssues = (
  design: Design,
  workload: WorkloadInput,
  { components, rules, ignoredRules = new Set(), version }: CheckOptions,
): SplitIssues & Pick<CheckedProfile, "findStricter"> => {
  const context = buildRuleContext(
    design,
    solveAt(design, workload, components),
    components,
    workload,
  );
  const findStricter = buildStricterFinder(rules, context, version);
  return {
    ...collectSplitIssues(
      rules,
      context,
      resolveDesignIgnores(design.ignore).entries,
      [...ignoredRules].map((rule) => ({ rule })),
      (issue, subject) => isOnlyReported(findStricter(issue.ruleId, subject.id)),
    ),
    findStricter,
  };
};

/** One design file, solved at the workload it declares, never at a profile. */
export const solveSource = (source: DesignSource, options: CheckOptions): SolvedSource => {
  const read = readSource(source, options.components);
  if (read.kind !== "read") return read;
  try {
    const { design, workload } = read;
    return {
      kind: "solved",
      design,
      workload,
      solution: solveAt(design, workload, options.components),
    };
  } catch (error) {
    return toRefusal(error);
  }
};

export function checkDesign(source: DesignSource, options: CheckOptions): CheckResult {
  const { design } = source;
  const read = readSource(source, options.components);
  if (read.kind !== "read") return { ...read, design };

  try {
    const named = options.gateProfiles ?? [];
    const profiles =
      named.length === 0
        ? [{ profile: undefined, ...getIssues(read.design, read.workload, options) }]
        : named.map((profileId): CheckedProfile => {
            const scoped = withProfile(read.workload, profileId);
            if (scoped === undefined) {
              throw new ConfiguredProfileMissing(profileId, design.designPath);
            }
            return { profile: profileId, ...getIssues(read.design, scoped, options) };
          });

    return {
      kind: "checked",
      design,
      migrated: read.migrated,
      profiles,
      getNodeName: (nodeId) => getNodeDisplayName(nodeId, read.design, options.components),
      slips: read.slips,
      ignoreNotes: read.writtenIgnores.flatMap((entry, index) =>
        resolveDesignIgnores(entry === undefined ? [] : [entry]).notes.map(({ text }) => ({
          text,
          index,
        })),
      ),
      wholeIgnores: new Set(
        resolveDesignIgnores(read.design.ignore)
          .entries.filter(({ at }) => at === undefined)
          .map(({ rule }) => rule),
      ),
    };
  } catch (error) {
    if (error instanceof ConfiguredProfileMissing) throw error;
    return { ...toRefusal(error), design };
  }
}

/**
 * A configured profile the workload does not declare.
 *
 * Thrown rather than reported per design, because it is a fact about the CONFIG
 * and not about this file — the same reasoning that makes an unknown ignored
 * rule id an error. A gate that silently skips the profile it was told to run
 * is a gate that has stopped gating, and the repo mid-rename this would
 * inconvenience gets a message naming both the profile and the file.
 */
export class ConfiguredProfileMissing extends Error {
  constructor(
    readonly profile: string,
    readonly file: string,
  ) {
    super(
      `\`gateProfiles\` names \`${profile}\`, which \`${file}\` does not declare. Add the profile or remove it from the config.`,
    );
    this.name = "ConfiguredProfileMissing";
  }
}
