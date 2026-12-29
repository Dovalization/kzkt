import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { z } from "zod";

import { FILE_ISSUES } from "../packages/kzkt/src/cli/file-issues";
import { readRelease } from "../packages/kzkt/src/cli/stricter";
import { RULES } from "../packages/kzkt/src/registry/loader";
import { RENAMED_RULE_IDS, RETIRED_RULE_IDS } from "../packages/kzkt/src/registry/renamed-rule-ids";
import { Severity } from "../packages/kzkt/src/registry/rule";
import { SOLVE_ISSUE_CATALOGUE } from "../packages/kzkt/src/simulation/solver";

import type { Rule } from "../packages/kzkt/src/registry/rule";

/**
 * The upgrade promise as a check. A snapshot holds what the last release shipped: each rule with
 * its level, its matcher and the issues that it yields to, each issue that has no rule file, and the names that the package exports. `findBrokenPromises` compares
 * the registry of today with it, and names each change that would reach a team with no warning.
 *
 * The commit of a release runs `pnpm exec tsx scripts/upgrade-promise.ts`. That writes the
 * snapshot again, and copies the design files of the repository to
 * `tests/format/released/<version>/`, where each release keeps the files that it wrote. It refuses
 * a second run for one version.
 *
 * The fields of the exported types are a check of the compiler. The script writes them as types to
 * `upgrade-promise.released-types.ts`, and the typecheck fails when a type loses one. That check
 * is one level deep: it does not see the type of a field, a field of a field, or the parameters of
 * a function.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SNAPSHOT_PATH = join(ROOT, "scripts", "upgrade-promise.released.json");
export const RELEASED_TYPES_PATH = join(ROOT, "scripts", "upgrade-promise.released-types.ts");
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
  /**
   * Each issue that has no rule file: those of the solver and those of a design file. A config can
   * name its id, and a rule can yield to one of the solver.
   */
  engineIssues: z.record(
    z.string(),
    z.strictObject({ severity: Severity, isSwitchable: z.boolean() }),
  ),
  /** The names that `packages/kzkt/src/index.ts` exports. */
  exports: z.array(z.string()),
  /** The fields of each type that it exports, one level deep. */
  types: z.record(z.string(), z.array(z.string())),
});
export type ReleasedSnapshot = z.infer<typeof ReleasedSnapshot>;

type ReleasedRule = ReleasedSnapshot["rules"][string];
type EngineIssue = ReleasedSnapshot["engineIssues"][string];

/** The registry of today, as the check and the snapshot read it. */
export interface CurrentRegistry {
  rules: readonly Rule[];
  renamedRuleIds: Readonly<Record<string, string>>;
  retiredRuleIds: ReadonlySet<string>;
  exportNames: readonly string[];
  engineIssues: Readonly<Record<string, EngineIssue>>;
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

/** The name of a field that the type has. A name that it does not have fails to compile. */
export type Has<Type, Field extends keyof Type> = Field;

const HIDDEN = ts.ModifierFlags.Private | ts.ModifierFlags.Protected;

/** A field that `keyof` gives and this repository declares: not one of `Error` or of `String`. */
const isOwnPublicField = (program: ts.Program, field: ts.Symbol): boolean => {
  const declarations = field.declarations ?? [];
  const isOfLibrary =
    declarations.length > 0 &&
    declarations.every((declaration) =>
      program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
    );
  const isHidden = declarations.some(
    (declaration) => (ts.getCombinedModifierFlags(declaration) & HIDDEN) !== 0,
  );
  return !isOfLibrary && !isHidden && !field.name.startsWith("__");
};

/** The fields of each type that a module exports, one level deep. A type with no field is not there. */
export const readExportedTypeFields = (modulePath: string): Record<string, string[]> => {
  const configPath = ts.findConfigFile(dirname(modulePath), (path) => ts.sys.fileExists(path));
  if (configPath === undefined) throw new Error(`No tsconfig.json is above ${modulePath}`);
  const { options } = ts.parseJsonConfigFileContent(
    ts.readConfigFile(configPath, (path) => ts.sys.readFile(path)).config,
    // The files of the program are the module and what it imports, not what the config includes.
    { ...ts.sys, readDirectory: () => [] },
    dirname(configPath),
  );
  const program = ts.createProgram([modulePath], { ...options, noEmit: true });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(modulePath);
  const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) throw new Error(`${modulePath} is not a module`);

  const entries = checker.getExportsOfModule(moduleSymbol).flatMap((exported) => {
    const isAlias = (exported.flags & ts.SymbolFlags.Alias) !== 0;
    const symbol = isAlias ? checker.getAliasedSymbol(exported) : exported;
    if ((symbol.flags & ts.SymbolFlags.Type) === 0) return [];
    const fields = checker
      .getPropertiesOfType(checker.getDeclaredTypeOfSymbol(symbol))
      .filter((field) => isOwnPublicField(program, field))
      .map((field) => field.name)
      .sort();
    return fields.length === 0 ? [] : [[exported.name, fields] as const];
  });
  return Object.fromEntries(entries.sort(([left], [right]) => (left < right ? -1 : 1)));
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
 * A rule that yields to an issue no more reports where only that issue did. A team can ignore a
 * rule, and an issue of the solver that a config can switch off. For that team the place did not
 * count, and it counts with this rule, so the check refuses the change. An issue of the solver
 * that stays on counted for each team. There the levels of the release decide: at the same level
 * or above, a reason is enough.
 */
const findYieldProblems = (
  rule: Rule,
  lostIds: readonly string[],
  levelIndexBefore: number,
  released: ReleasedSnapshot,
): string[] =>
  lostIds.flatMap((otherId) => {
    const lost = `yields to \`${otherId}\` no more, so it reports at more places.`;
    const noRecord =
      "No record makes this change report for one version: keep the entry, or build the record first.";
    const solverIssue = released.engineIssues[otherId];
    if (solverIssue === undefined || solverIssue.isSwitchable) {
      return [
        `${lost} A team that ignores \`${otherId}\` gets a build that fails with no warning. ${noRecord}`,
      ];
    }
    if (Severity.options.indexOf(solverIssue.severity) < levelIndexBefore) {
      return [
        `${lost} \`${otherId}\` is at ${solverIssue.severity} in kzkt ${released.version}, below this rule, so a build can fail where only that issue reported. ${noRecord}`,
      ];
    }
    return rule.notStricter === undefined
      ? [
          `${lost} \`${otherId}\` stays on, at ${solverIssue.severity} in kzkt ${released.version}, so the place counted already. Add \`notStricter\` with the reason.`,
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
 * An issue with no rule file has no record that holds it back for one version. So its level cannot
 * go up, and a new one cannot start above info. A config can name its id, so an id that is gone
 * needs its row in the lists of old ids, and an issue that a config could switch off stays so.
 */
const findEngineIssueProblems = (
  released: ReleasedSnapshot,
  { engineIssues, renamedRuleIds, retiredRuleIds }: CurrentRegistry,
): string[] => {
  const last = released.version;
  const releasedIds = Object.keys(released.engineIssues);
  const noRecord = "An issue with no rule file has no record that holds it back for one version";

  const changed = Object.entries(engineIssues).flatMap(([issueId, today]) => {
    const releasedId =
      released.engineIssues[issueId] === undefined
        ? releasedIds.find((oldId) => renamedRuleIds[oldId] === issueId)
        : issueId;
    const before = releasedId === undefined ? undefined : released.engineIssues[releasedId];
    if (before === undefined) {
      return today.severity === "info"
        ? []
        : [
            `issue \`${issueId}\` is new since kzkt ${last}, at ${today.severity}. ${noRecord}: a new issue starts at info.`,
          ];
    }
    return [
      ...(Severity.options.indexOf(today.severity) > Severity.options.indexOf(before.severity)
        ? [
            `issue \`${issueId}\`: the level went from ${before.severity} to ${today.severity} since kzkt ${last}. ${noRecord}: keep the level.`,
          ]
        : []),
      ...(before.isSwitchable && !today.isSwitchable
        ? [
            `issue \`${issueId}\`: a config could switch it off in kzkt ${last}, and it cannot now. A config that ignores it would be refused: keep it as it was.`,
          ]
        : []),
    ];
  });
  const gone = releasedIds
    .filter(
      (releasedId) =>
        engineIssues[releasedId] === undefined &&
        renamedRuleIds[releasedId] === undefined &&
        !retiredRuleIds.has(releasedId),
    )
    .map(
      (releasedId) =>
        `issue \`${releasedId}\` of kzkt ${last} is gone, and a config can name it. Add a row to \`RENAMED_RULE_IDS\` or to \`RETIRED_RULE_IDS\`.`,
    );

  return [...changed, ...gone];
};

/**
 * Each change since the release that the promise does not allow, as a sentence that says what to
 * add. An empty list: the promise holds.
 */
export const findBrokenPromises = (
  released: ReleasedSnapshot,
  current: CurrentRegistry,
): string[] => {
  const { rules, renamedRuleIds, retiredRuleIds, exportNames } = current;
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
    ...findEngineIssueProblems(released, current),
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
  engineIssues: Object.fromEntries(
    [...SOLVE_ISSUE_CATALOGUE, ...FILE_ISSUES].map(({ ruleId, severity, isSwitchable }) => [
      ruleId,
      { severity, isSwitchable },
    ]),
  ),
});

/** What the release of `version` ships, from the registry of today. */
export const buildSnapshot = (
  version: string,
  current: CurrentRegistry,
  types: ReleasedSnapshot["types"],
): ReleasedSnapshot => ({
  version,
  rules: Object.fromEntries(
    current.rules.map(({ id, severity, match, supersededBy = [] }) => [
      id,
      { severity, match, supersededBy },
    ]),
  ),
  engineIssues: { ...current.engineIssues },
  exports: [...current.exportNames],
  types,
});

/** The fields of the snapshot as types, for the typecheck. */
export const formatReleasedTypes = ({ version, types }: ReleasedSnapshot): string => {
  const entries = Object.entries(types);
  const toUnion = (fields: readonly string[]): string =>
    fields.map((field) => JSON.stringify(field)).join(" | ");

  return [
    `// Written by \`scripts/upgrade-promise.ts\` from the snapshot of kzkt ${version}. Do not edit.`,
    "//",
    "// Each line names the fields that an exported type had in that release, one level deep.",
    "// A line that does not compile: the type lost a field. Keep the field for one version.",
    `import type { ${entries.map(([name]) => name).join(", ")} } from "../packages/kzkt/src/index";`,
    'import type { Has } from "./upgrade-promise";',
    "",
    "export type ReleasedFields = [",
    ...entries.map(([name, fields]) => `  Has<${name}, ${toUnion(fields)}>,`),
    "];",
    "",
  ].join("\n");
};

/**
 * One snapshot for each release. A second run for the same version would write the registry of
 * today under the name of the last release, and the check would compare the registry with itself.
 */
export const assertNotYetWritten = (released: ReleasedSnapshot, packageVersion: string): void => {
  if (released.version !== packageVersion) return;
  throw new Error(
    `The snapshot of kzkt ${packageVersion} exists. Change the version of the package first: the commit of a release runs this script, and no other commit does. For a second run in that commit, put the snapshot of the last release back first.`,
  );
};

export const main = (): number => {
  const version = readPackageVersion();
  assertNotYetWritten(readReleasedSnapshot(), version);
  const types = readExportedTypeFields(INDEX_PATH);
  const snapshot = buildSnapshot(version, readCurrentRegistry(), types);
  writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  writeFileSync(RELEASED_TYPES_PATH, formatReleasedTypes(snapshot), "utf8");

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
