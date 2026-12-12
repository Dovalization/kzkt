import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { UnsupportedVersionError } from "kzkt/design/format/errors";
import { parseDesignText } from "kzkt/design/format/text";
import { findIntegrityProblems } from "kzkt/design/integrity";
import { REGISTRY_VERSION } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";

import type { Design } from "kzkt/design/design";
import type { DiscoveredDesign } from "kzkt/design/format/discover";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Rule } from "kzkt/registry/rule";
import type { Finding, SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * One design, read and judged. No I/O — the caller hands the text in.
 *
 * The engine cannot read a file: `packages/kzkt/src/**` is fenced against
 * `node:*`, which was decided for the client bundle and pays out here as
 * layering nobody had to design. So this module is the pipeline and `main.ts`
 * is the shell that feeds it.
 *
 * **The pipeline is the app's, called the same way.** `solve` then
 * `collectFindings(rules, ruleContext(...))` is exactly what
 * `findings-provider.tsx` does, and `tests/cli/check.test.ts` asserts the two
 * agree on the golden corpus rather than trusting that they will. A CLI that
 * quietly disagreed with the canvas would be worse than no CLI: the gate's
 * whole claim is that it fails your build for the reason the tool showed you.
 */

/** Everything a checker needs that is not on disk. */
export interface CheckOptions {
  components: ReadonlyMap<string, ComponentDefinition>;
  rules: readonly Rule[];
  /** Named profiles to run. Empty runs the workload exactly as declared. */
  gateProfiles?: readonly string[] | undefined;
}

/** One design file, as text. */
export interface DesignSource {
  design: DiscoveredDesign;
  designText: string;
}

export interface CheckedProfile {
  /** The profile's id, or `undefined` for the workload as declared. */
  profile: string | undefined;
  findings: readonly Finding[];
}

export type CheckResult =
  | { kind: "checked"; design: DiscoveredDesign; migrated: boolean; profiles: CheckedProfile[] }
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

  // Keyed by the id the override names, which the schema now guarantees is
  // there — `id` is required on a profile's request class override, so the skip this
  // carried for an id-less one is unreachable. A parsed file could never
  // produce one anyway: the id is the KEY under `workload.profiles`, and
  // `toWorkload` reads it back off that key.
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
  | { kind: "read"; design: Design; workload: WorkloadInput; migrated: boolean }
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
    };
  } catch (error) {
    return toRefusal(error);
  }
};

const solveAt = (
  design: Design,
  workload: WorkloadInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): SolveResult => solve({ design, workload, registryVersion: REGISTRY_VERSION }, { components });

const getFindings = (
  design: Design,
  workload: WorkloadInput,
  { components, rules }: CheckOptions,
): readonly Finding[] =>
  collectFindings(
    rules,
    buildRuleContext(design, solveAt(design, workload, components), components, workload),
  );

/**
 * One design file, solved at the workload it declares — never a profile. A
 * profile is a gate concept, "run it again at Black Friday", and a comparison
 * is about what the edit did, which means holding traffic still. Invariant 4
 * says the workload is a pinned input to `solve`, and this is what pinning it
 * looks like from outside.
 */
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
        ? [{ profile: undefined, findings: getFindings(read.design, read.workload, options) }]
        : named.map((profileId): CheckedProfile => {
            const scoped = withProfile(read.workload, profileId);
            if (scoped === undefined) {
              throw new ConfiguredProfileMissing(profileId, design.designPath);
            }
            return { profile: profileId, findings: getFindings(read.design, scoped, options) };
          });

    return { kind: "checked", design, migrated: read.migrated, profiles };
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
