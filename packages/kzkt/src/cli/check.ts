import { fromDesignDocument, fromWorkloadDocument } from "kzkt/design/format/document";
import { UnsupportedVersionError } from "kzkt/design/format/errors";
import { parseDesignText, parseLayoutText, parseWorkloadText } from "kzkt/design/format/text";
import { findIntegrityProblems } from "kzkt/design/integrity";
import { REGISTRY_VERSION } from "kzkt/registry/loader";
import { ruleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";

import type { Design } from "kzkt/design/design";
import type { DiscoveredDesign } from "kzkt/design/format/discover";
import type { ComponentDef } from "kzkt/registry/component";
import type { Rule } from "kzkt/registry/rule";
import type { Finding } from "kzkt/simulation/output";
import type { WorkloadSpec } from "kzkt/simulation/workload";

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
  components: ReadonlyMap<string, ComponentDef>;
  rules: readonly Rule[];
  /** Named profiles to run. Empty runs the workload exactly as declared. */
  gateProfiles?: readonly string[] | undefined;
}

/** The three files, as text. `layout` and `workload` may be absent. */
export interface DesignSource {
  design: DiscoveredDesign;
  designText: string;
  layoutText: string | undefined;
  workloadText: string | undefined;
}

export interface CheckedProfile {
  /** The profile's id, or `undefined` for the workload as declared. */
  profile: string | undefined;
  findings: readonly Finding[];
}

export type CheckOutcome =
  | { kind: "checked"; design: DiscoveredDesign; migrated: boolean; profiles: CheckedProfile[] }
  /** The file is the problem: it did not parse, or it does not hold together. */
  | { kind: "rejected"; design: DiscoveredDesign; file: string; reason: string }
  /** The TOOL is the problem: this build is too old to read the file. */
  | { kind: "unsupported"; design: DiscoveredDesign; file: string; reason: string };

/**
 * A design with no `workload.yaml` is complete and uncheckable, and the format
 * says so: refusing to invent one is `docs/FORMAT.md` §1, and inventing one
 * would grade somebody's architecture against a number they did not choose.
 */
const MISSING_WORKLOAD = "no `workload.yaml` beside it, so there is no traffic to check it against";

/** A profile's overrides applied to the declared workload. */
const withProfile = (workload: WorkloadSpec, profileId: string): WorkloadSpec | undefined => {
  const profile = workload.profiles?.find((each) => each.id === profileId);
  if (profile === undefined) return undefined;

  // Keyed by the id the override names. A profile segment with no id names
  // nothing to override — the format refuses to WRITE one, and a hand-edited
  // file that carries one is skipped rather than applied to a guess.
  const overrides = new Map(
    (profile.segments ?? []).flatMap((each) => (each.id === undefined ? [] : [[each.id, each]])),
  );

  return {
    ...workload,
    rps: profile.rps,
    segments: workload.segments.map((segment) => {
      const override = overrides.get(segment.id);
      if (override === undefined) return segment;
      // Only the keys the override actually STATES. A plain spread would put
      // `label: undefined` over a required field, because a partial's absent
      // members are present-and-undefined once it has been parsed.
      const stated = Object.fromEntries(
        Object.entries(override).filter(([, value]) => value !== undefined),
      );
      return { ...segment, ...stated, id: segment.id };
    }),
  };
};

const findingsFor = (
  design: Design,
  workload: WorkloadSpec,
  { components, rules }: CheckOptions,
): readonly Finding[] => {
  const solution = solve({ design, workload, registryVersion: REGISTRY_VERSION }, { components });
  return collectFindings(rules, ruleContext(design, solution, components, workload));
};

export function checkDesign(source: DesignSource, options: CheckOptions): CheckOutcome {
  const { design } = source;

  try {
    const parsed = parseDesignText(source.designText);
    const layout = source.layoutText === undefined ? undefined : parseLayoutText(source.layoutText);

    if (source.workloadText === undefined) {
      return { kind: "rejected", design, file: design.workloadPath, reason: MISSING_WORKLOAD };
    }
    const workloadDocument = parseWorkloadText(source.workloadText);

    const document = fromDesignDocument(parsed.document, layout?.document);
    const workload = fromWorkloadDocument(workloadDocument.document);

    const problems = findIntegrityProblems(document, options.components);
    const firstProblem = problems[0];
    if (firstProblem !== undefined) {
      return {
        kind: "rejected",
        design,
        file: design.designPath,
        reason: `${firstProblem.subject}: ${firstProblem.detail}${problems.length > 1 ? ` (and ${(problems.length - 1).toString()} more)` : ""}`,
      };
    }

    const named = options.gateProfiles ?? [];
    if (named.length === 0) {
      return {
        kind: "checked",
        design,
        migrated: parsed.migratedFrom !== undefined,
        profiles: [{ profile: undefined, findings: findingsFor(document, workload, options) }],
      };
    }

    const profiles = named.map((profileId): CheckedProfile => {
      const scoped = withProfile(workload, profileId);
      if (scoped === undefined) {
        throw new ConfiguredProfileMissing(profileId, design.workloadPath);
      }
      return { profile: profileId, findings: findingsFor(document, scoped, options) };
    });

    return { kind: "checked", design, migrated: parsed.migratedFrom !== undefined, profiles };
  } catch (error) {
    if (error instanceof UnsupportedVersionError) {
      return { kind: "unsupported", design, file: error.file, reason: error.message };
    }
    if (error instanceof ConfiguredProfileMissing) throw error;
    return {
      kind: "rejected",
      design,
      file: design.designPath,
      reason: error instanceof Error ? error.message : String(error),
    };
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
