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
export const readRelease = (version: string): Release | undefined => {
  const [, major, minor] = /^(\d+)\.(\d+)\./.exec(version) ?? [];
  if (major === undefined || minor === undefined) return undefined;
  return { major: Number(major), minor: Number(minor) };
};

const isOfRelease = (version: string | undefined, running: Release): version is string => {
  const release = version === undefined ? undefined : readRelease(version);
  return release?.major === running.major && release.minor === running.minor;
};

/** What a version made stricter about a rule, in the order in which a place reads it. */
const listStricter = (rule: Rule, running: Release): Stricter[] => {
  const blocksFrom = `${running.major}.${running.minor + 1}.0`;
  return [
    ...(isOfRelease(rule.introducedIn, running)
      ? [{ change: "new-rule" as const, since: rule.introducedIn, blocksFrom }]
      : []),
    ...(isOfRelease(rule.stricterIn?.version, running)
      ? [{ change: "new-place" as const, since: rule.stricterIn.version, blocksFrom }]
      : []),
    ...(isOfRelease(rule.raisedIn?.version, running)
      ? [
          {
            change: "higher-level" as const,
            since: rule.raisedIn.version,
            blocksFrom,
            levelBefore: rule.raisedIn.from,
          },
        ]
      : []),
  ];
};

/** What the running version made stricter about a rule, for a text about the rule and no place. */
export const listStricterChanges = (rule: Rule, engineVersion: string | undefined): Stricter[] => {
  const running = engineVersion === undefined ? undefined : readRelease(engineVersion);
  return running === undefined ? [] : listStricter(rule, running);
};

/**
 * What the running version made stricter about a rule at one place. `placesBefore` is what the
 * matcher of the version before finds, for a rule that keeps one.
 */
const findStricter = (
  rule: Rule,
  running: Release,
  placeId: string | undefined,
  placesBefore: ReadonlySet<string> | undefined,
): Stricter | undefined => {
  const isFoundBefore = placeId !== undefined && placesBefore?.has(placeId) === true;
  return listStricter(rule, running).find((each) => each.change !== "new-place" || !isFoundBefore);
};

/** What the running version made stricter about a rule at a place of one solve. */
export type FindStricter = (ruleId: string, placeId: string | undefined) => Stricter | undefined;

/** Without a version, no rule is in its first version. */
export const buildStricterFinder = (
  rules: readonly Rule[],
  context: RuleContext,
  engineVersion: string | undefined,
): FindStricter => {
  const running = engineVersion === undefined ? undefined : readRelease(engineVersion);
  if (running === undefined) return () => undefined;

  const rulesById = new Map(rules.map((rule) => [rule.id, rule]));
  const placesBefore = new Map(
    rules.flatMap((rule) => {
      if (!isOfRelease(rule.stricterIn?.version, running)) return [];
      const { nodes, edges } = matchSubjects(rule.stricterIn.before, context);
      return [[rule.id, new Set([...nodes, ...edges])] as const];
    }),
  );

  return (ruleId, placeId) => {
    const rule = rulesById.get(ruleId);
    if (rule === undefined) return undefined;
    return findStricter(rule, running, placeId, placesBefore.get(ruleId));
  };
};

/**
 * Whether an issue has no effect on the verdict at a place. There it takes the place of no rule
 * that yields to it (`supersededBy`), so that the older issue counts as it did.
 */
export const isOnlyReported = (stricter: Stricter | undefined): boolean =>
  stricter !== undefined && stricter.change !== "higher-level";

/** The part of an annotation that decides if it counts against `failOn`. */
interface Counted {
  severity: Severity;
  isIgnored?: boolean;
  isIgnoredByConfig?: boolean;
  stricter?: Stricter | undefined;
}

/** The level at which an issue counts against `failOn` in this version. Absent: it does not count. */
export const getCountedSeverity = ({
  severity,
  isIgnored,
  isIgnoredByConfig,
  stricter,
}: Counted): Severity | undefined => {
  if (isIgnored || isIgnoredByConfig) return undefined;
  if (stricter === undefined) return severity;
  return stricter.change === "higher-level" ? stricter.levelBefore : undefined;
};

export const LEVEL_NAME: Record<Severity, string> = {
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
