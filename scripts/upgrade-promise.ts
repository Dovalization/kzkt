import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { z } from "zod";

import { readRelease } from "../packages/kzkt/src/cli/stricter";
import { RULES } from "../packages/kzkt/src/registry/loader";
import { RENAMED_RULE_IDS, RETIRED_RULE_IDS } from "../packages/kzkt/src/registry/renamed-rule-ids";
import { Severity } from "../packages/kzkt/src/registry/rule";
import { SOLVE_ISSUE_CATALOGUE } from "../packages/kzkt/src/simulation/solver";

import type { Rule } from "../packages/kzkt/src/registry/rule";

/**
 * The upgrade promise as a check. A snapshot holds what the last release shipped: each rule with
 * its level, its matcher and the issues that it yields to, the level of each issue of the solver, and the names that the package exports. `findBrokenPromises` compares
 * the registry of today with it, and names each change that would reach a team with no warning.
 *
 * The commit of a release runs `pnpm exec tsx scripts/upgrade-promise.ts`. That writes the
 * snapshot again, and copies the design files of the repository to
 * `tests/format/released/<version>/`, where each release keeps the files that it wrote.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SNAPSHOT_PATH = join(ROOT, "scripts", "upgrade-promise.released.json");
const INDEX_PATH = join(ROOT, "packages", "kzkt", "src", "index.ts");
const PACKAGE_PATH = join(ROOT, "packages", "kzkt", "package.json");
/** The design files that the repository keeps with the released kzkt. */
const DESIGN_PATHS = ["designs-template/shop.design.yaml", "kzkt/checkout.design.yaml"];

export const ReleasedSnapshot = z.strictObject({
  version: z.string(),
  rules: z.record(
    z.string(),
    // The matcher stays as the release wrote it. A later schema can have other clauses.
    z.strictObject({ severity: Severity, match: z.unknown(), supersededBy: z.array(z.string()) }),
  ),
  /** The level of each issue of the solver. A rule can yield to one. */
  solverIssues: z.record(z.string(), Severity),
  /** The names that `packages/kzkt/src/index.ts` exports. */
  exports: z.array(z.string()),
});
export type ReleasedSnapshot = z.infer<typeof ReleasedSnapshot>;

type ReleasedRule = ReleasedSnapshot["rules"][string];

/** The registry of today, as the check and the snapshot read it. */
export interface CurrentRegistry {
  rules: readonly Rule[];
  renamedRuleIds: Readonly<Record<string, string>>;
  retiredRuleIds: ReadonlySet<string>;
  exportNames: readonly string[];
  solverIssues: Readonly<Record<string, Severity>>;
}

/** The names that a module exports. It refuses a form that hides a name. */
export const readExportNames = (source: string): string[] => {
  const file = ts.createSourceFile("index.ts", source, ts.ScriptTarget.Latest);
  return file.statements
    .flatMap((statement) => {
      const exported = ts.isExportDeclaration(statement) ? statement.exportClause : undefined;
      if (exported === undefined || !ts.isNamedExports(exported)) {
        throw new Error(
          `The check of the exports reads only \`export { name } from\`, and found: ${statement.getText(file)}`,
        );
      }
      return exported.elements.map((element) => element.name.text);
    })
    .sort();
};

/** The same text for the same value: the keys of each object are in order. */
const toCanonicalText = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([left], [right]) => (left < right ? -1 : 1)))
      : inner,
  );

/** Below zero where the left version is of an earlier release. A patch is of the same release. */
const compareReleases = (leftVersion: string, rightVersion: string): number => {
  const left = readRelease(leftVersion);
  const right = readRelease(rightVersion);
  if (left === undefined || right === undefined) {
    throw new Error(`\`${leftVersion}\` or \`${rightVersion}\` is not a version of kzkt`);
  }
  return left.major - right.major || left.minor - right.minor;
};

/** The forms that the release has of a rule: the rule itself, or each rule that took its id. */
const listReleasedForms = (
  ruleId: string,
  released: ReleasedSnapshot,
  renamedRuleIds: CurrentRegistry["renamedRuleIds"],
): ReleasedRule[] => {
  const own = released.rules[ruleId];
  if (own !== undefined) return [own];
  return Object.entries(released.rules)
    .filter(([releasedId]) => renamedRuleIds[releasedId] === ruleId)
    .map(([, form]) => form);
};

const findLevelProblems = (rule: Rule, forms: readonly ReleasedRule[], last: string): string[] => {
  const levelIndexes = forms.map((form) => Severity.options.indexOf(form.severity));
  const levelBefore = Severity.options[Math.min(...levelIndexes)];
  const { raisedIn } = rule;
  const isAnnounced = raisedIn !== undefined && compareReleases(raisedIn.version, last) > 0;

  if (
    levelBefore !== undefined &&
    Severity.options.indexOf(rule.severity) > Math.min(...levelIndexes)
  ) {
    if (!isAnnounced) {
      return [
        `the level went from ${levelBefore} to ${rule.severity} since kzkt ${last}. Add \`raisedIn\` with the version that ships it and \`from: ${levelBefore}\`.`,
      ];
    }
    return raisedIn.from === levelBefore
      ? []
      : [`\`raisedIn.from\` is ${raisedIn.from}, and kzkt ${last} has the rule at ${levelBefore}.`];
  }
  if (isAnnounced) {
    return [
      `\`raisedIn\` names ${raisedIn.version}, and the level is the level of kzkt ${last}. Remove it, or correct its version.`,
    ];
  }
  return raisedIn !== undefined && compareReleases(raisedIn.version, last) < 0
    ? [`\`raisedIn\` names ${raisedIn.version}, a version before kzkt ${last}. Remove it.`]
    : [];
};

const findMatcherProblems = (rule: Rule, isChanged: boolean, last: string): string[] => {
  const { stricterIn, notStricter } = rule;
  const isAnnounced = stricterIn !== undefined && compareReleases(stricterIn.version, last) > 0;

  if (isChanged) {
    return isAnnounced || notStricter !== undefined
      ? []
      : [
          `\`match\` changed since kzkt ${last}. Add \`stricterIn\` with the version that ships it and the old matcher as \`before\`. If the new matcher finds no more, add \`notStricter\` with the reason.`,
        ];
  }
  return [
    ...(isAnnounced
      ? [
          `\`stricterIn\` names ${stricterIn.version}, and \`match\` is the matcher of kzkt ${last}. Remove it, or correct its version.`,
        ]
      : []),
    ...(stricterIn !== undefined && compareReleases(stricterIn.version, last) < 0
      ? [`\`stricterIn\` names ${stricterIn.version}, a version before kzkt ${last}. Remove it.`]
      : []),
  ];
};

/** The issues that the rule of the release yields to and the rule of today does not. */
const listLostYields = (
  rule: Rule,
  forms: readonly ReleasedRule[],
  renamedRuleIds: CurrentRegistry["renamedRuleIds"],
): string[] => {
  const kept = new Set(rule.supersededBy);
  const yieldedTo = new Set(forms.flatMap((form) => form.supersededBy));
  return [...yieldedTo].filter(
    (otherId) => !kept.has(otherId) && !kept.has(renamedRuleIds[otherId] ?? otherId),
  );
};

/**
 * A rule that yields to an issue no more reports where only that issue did. Where that issue is at
 * the same level or above, the place counted already, and a reason is enough. Where it is below,
 * the change can fail a build, and no record of a rule file makes it report for one version. The
 * levels are those of the release.
 *
 * A limit: where a team ignores the other issue, the place did not count, and it counts with this
 * rule. The check does not see that.
 */
const findYieldProblems = (
  rule: Rule,
  lostIds: readonly string[],
  levelIndexBefore: number,
  released: ReleasedSnapshot,
): string[] =>
  lostIds.flatMap((otherId) => {
    const otherLevel = released.rules[otherId]?.severity ?? released.solverIssues[otherId];
    if (otherLevel === undefined) {
      throw new Error(
        `The snapshot of kzkt ${released.version} has no level for \`${otherId}\`, which \`${rule.id}\` yields to.`,
      );
    }
    const lost = `yields to \`${otherId}\` no more, so it reports at more places.`;
    if (Severity.options.indexOf(otherLevel) < levelIndexBefore) {
      return [
        `${lost} \`${otherId}\` is at ${otherLevel} in kzkt ${released.version}, below this rule, so a build can fail where only that issue reported. No record makes this change report for one version: keep the entry.`,
      ];
    }
    return rule.notStricter === undefined
      ? [
          `${lost} \`${otherId}\` is at ${otherLevel} in kzkt ${released.version}, not below this rule, so the place counted already. Add \`notStricter\` with the reason.`,
        ]
      : [];
  });

const findRuleProblems = (
  rule: Rule,
  released: ReleasedSnapshot,
  renamedRuleIds: CurrentRegistry["renamedRuleIds"],
): string[] => {
  const last = released.version;
  const forms = listReleasedForms(rule.id, released, renamedRuleIds);
  const isNewAfterRelease =
    rule.introducedIn !== undefined && compareReleases(rule.introducedIn, last) > 0;

  if (forms.length === 0) {
    return isNewAfterRelease
      ? []
      : [`is new since kzkt ${last}. Add \`introducedIn\` with the version that ships it.`];
  }

  const match = toCanonicalText(rule.match);
  const isMatcherChanged = forms.some((form) => toCanonicalText(form.match) !== match);
  const lostIds = listLostYields(rule, forms, renamedRuleIds);
  const levelIndexBefore = Math.min(
    ...forms.map((form) => Severity.options.indexOf(form.severity)),
  );
  const isReasonUnused =
    rule.notStricter !== undefined && !isMatcherChanged && lostIds.length === 0;

  return [
    ...(isNewAfterRelease
      ? [`\`introducedIn\` is ${rule.introducedIn}, and kzkt ${last} has the rule.`]
      : []),
    ...findLevelProblems(rule, forms, last),
    ...findMatcherProblems(rule, isMatcherChanged, last),
    ...findYieldProblems(rule, lostIds, levelIndexBefore, released),
    ...(isReasonUnused
      ? [
          `\`notStricter\` explains no change: \`match\` and \`supersededBy\` are those of kzkt ${last}. Remove it.`,
        ]
      : []),
  ];
};

/**
 * Each change since the release that the promise does not allow, as a sentence that says what to
 * add. An empty list: the promise holds.
 */
export const findBrokenPromises = (
  released: ReleasedSnapshot,
  { rules, renamedRuleIds, retiredRuleIds, exportNames }: CurrentRegistry,
): string[] => {
  const currentIds = new Set(rules.map((rule) => rule.id));
  const hasNoRecord = (releasedId: string): boolean =>
    !currentIds.has(releasedId) &&
    renamedRuleIds[releasedId] === undefined &&
    !retiredRuleIds.has(releasedId);

  return [
    ...rules.flatMap((rule) =>
      findRuleProblems(rule, released, renamedRuleIds).map(
        (problem) => `rule \`${rule.id}\`: ${problem}`,
      ),
    ),
    ...Object.keys(released.rules)
      .filter(hasNoRecord)
      .map(
        (releasedId) =>
          `rule \`${releasedId}\` of kzkt ${released.version} is gone. Add a row to \`RENAMED_RULE_IDS\` or to \`RETIRED_RULE_IDS\`.`,
      ),
    ...released.exports
      .filter((name) => !exportNames.includes(name))
      .map(
        (name) =>
          `the package exports \`${name}\` no more. Keep the name as an alias for one version.`,
      ),
  ];
};

export const readReleasedSnapshot = (): ReleasedSnapshot =>
  ReleasedSnapshot.parse(JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")));

export const readPackageVersion = (): string =>
  z.object({ version: z.string() }).parse(JSON.parse(readFileSync(PACKAGE_PATH, "utf8"))).version;

export const readCurrentRegistry = (): CurrentRegistry => ({
  rules: RULES,
  renamedRuleIds: RENAMED_RULE_IDS,
  retiredRuleIds: RETIRED_RULE_IDS,
  exportNames: readExportNames(readFileSync(INDEX_PATH, "utf8")),
  solverIssues: Object.fromEntries(
    SOLVE_ISSUE_CATALOGUE.map(({ ruleId, severity }) => [ruleId, severity]),
  ),
});

/** What the release of `version` ships, from the registry of today. */
export const buildSnapshot = (version: string, current: CurrentRegistry): ReleasedSnapshot => ({
  version,
  rules: Object.fromEntries(
    current.rules.map(({ id, severity, match, supersededBy = [] }) => [
      id,
      { severity, match, supersededBy },
    ]),
  ),
  solverIssues: { ...current.solverIssues },
  exports: [...current.exportNames],
});

export const main = (): number => {
  const version = readPackageVersion();
  const snapshot = buildSnapshot(version, readCurrentRegistry());
  writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");

  const designFolder = join(ROOT, "tests", "format", "released", version);
  mkdirSync(designFolder, { recursive: true });
  DESIGN_PATHS.forEach((path) => {
    copyFileSync(join(ROOT, path), join(designFolder, path.slice(path.lastIndexOf("/") + 1)));
  });

  process.stdout.write(`The snapshot of kzkt ${version}: ${SNAPSHOT_PATH}\n`);
  process.stdout.write(`The design files of kzkt ${version}: ${designFolder}\n`);
  return 0;
};

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main();
}
