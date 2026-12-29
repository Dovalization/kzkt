import { matchSubjects } from "kzkt/simulation/rules/matcher";

import type { Rule, Severity } from "kzkt/registry/rule";
import type { RuleContext } from "kzkt/simulation/rules/context";

/**
 * A rule that gets stricter only reports in its first version, and can fail a build from the
 * next one. Stricter means a new rule, a rule that finds more places, or a rule at a higher level.
 */

interface StricterVersions {
  /** The version that made the rule stricter. */
  since: string;
  /** The first version that counts the issue at its own level. */
  blocksFrom: string;
}

/** What made a rule stricter at one place, in the version of kzkt that runs. */
export type Stricter =
  | (StricterVersions & { change: "new-rule" | "new-place" })
  /** `levelBefore` is the level that counts until `blocksFrom`. */
  | (StricterVersions & { change: "higher-level"; levelBefore: Severity });

interface Release {
  major: number;
  minor: number;
}

/** A patch version continues the version that it repairs, so the first two numbers decide. */
const readRelease = (version: string): Release | undefined => {
  const [, major, minor] = /^(\d+)\.(\d+)\./.exec(version) ?? [];
  if (major === undefined || minor === undefined) return undefined;
  return { major: Number(major), minor: Number(minor) };
};

const isOfRelease = (version: string | undefined, running: Release): version is string => {
  const release = version === undefined ? undefined : readRelease(version);
  return release?.major === running.major && release.minor === running.minor;
};

/**
 * For each rule that keeps the matcher of the version before, the places that the old matcher
 * finds.
 */
export const findPlacesBefore = (
  rules: readonly Rule[],
  context: RuleContext,
): ReadonlyMap<string, ReadonlySet<string>> =>
  new Map(
    rules.flatMap((rule) => {
      if (rule.stricterIn === undefined) return [];
      const { nodes, edges } = matchSubjects(rule.stricterIn.before, context);
      return [[rule.id, new Set([...nodes, ...edges])] as const];
    }),
  );

/**
 * What the running version made stricter about a rule at one place. `placesBefore` is what the
 * matcher of the version before finds, for a rule that keeps one.
 */
export const findStricter = (
  rule: Rule,
  engineVersion: string,
  placeId: string | undefined,
  placesBefore: ReadonlySet<string> | undefined,
): Stricter | undefined => {
  const running = readRelease(engineVersion);
  if (running === undefined) return undefined;
  const blocksFrom = `${running.major}.${running.minor + 1}.0`;
  const isFoundBefore = placeId !== undefined && placesBefore?.has(placeId) === true;

  if (isOfRelease(rule.introducedIn, running)) {
    return { change: "new-rule", since: rule.introducedIn, blocksFrom };
  }
  if (!isFoundBefore && isOfRelease(rule.stricterIn?.version, running)) {
    return { change: "new-place", since: rule.stricterIn.version, blocksFrom };
  }
  if (isOfRelease(rule.raisedIn?.version, running)) {
    return {
      change: "higher-level",
      since: rule.raisedIn.version,
      blocksFrom,
      levelBefore: rule.raisedIn.from,
    };
  }
  return undefined;
};

/** The part of an annotation that decides if it counts against `failOn`. */
interface Counted {
  severity: Severity;
  isIgnored?: boolean;
  stricter?: Stricter | undefined;
}

/**
 * The level at which an issue counts against `failOn` in this version. Absent: it does not count.
 * The rules that the config file ignores are not known here.
 */
export const getCountedSeverity = ({
  severity,
  isIgnored,
  stricter,
}: Counted): Severity | undefined => {
  if (isIgnored) return undefined;
  if (stricter === undefined) return severity;
  return stricter.change === "higher-level" ? stricter.levelBefore : undefined;
};

const LEVEL_NAME: Record<Severity, string> = {
  error: "an error",
  warn: "a warning",
  info: "a note",
};

/**
 * What an issue says after its message in every format, so that a build that passes with an error
 * in its report explains itself. "Can block", because `failOn` decides if the level blocks.
 */
export const formatStricterNote = (stricter: Stricter | undefined, severity: Severity): string => {
  if (stricter === undefined) return "";
  const { since, blocksFrom } = stricter;
  if (stricter.change === "higher-level") {
    return ` — ${LEVEL_NAME[stricter.levelBefore]} before kzkt ${since}, counts as ${LEVEL_NAME[severity]} from kzkt ${blocksFrom}`;
  }
  if (stricter.change === "new-place") {
    return ` — the rule finds more since kzkt ${since}, can block here from kzkt ${blocksFrom}`;
  }
  return ` — new in kzkt ${since}, can block from kzkt ${blocksFrom}`;
};
