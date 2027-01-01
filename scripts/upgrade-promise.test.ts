import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { Rule } from "../packages/kzkt/src/registry/rule";
import {
  assertNotYetWritten,
  findBrokenPromises,
  formatReleasedTypes,
  readCurrentRegistry,
  readExportedTypeFields,
  readExportNames,
  readPackageVersion,
  readReleasedSnapshot,
  RELEASED_TYPES_PATH,
} from "./upgrade-promise";

import type { CurrentRegistry, Has, ReleasedSnapshot } from "./upgrade-promise";

/**
 * The upgrade promise, held by a machine: what changed in the registry since the last release
 * says so in the rule file, or the check fails.
 */

const WITHOUT_TIMEOUT = { kind: "edge", where: { edge: { hasRetry: true, hasTimeout: false } } };
const WITH_RETRY = { kind: "edge", where: { edge: { hasRetry: true } } };

/** The release of the tests: kzkt 0.4.0, with one rule at `warn` and two exports. */
const RELEASED: ReleasedSnapshot = {
  version: "0.4.0",
  rules: { "retry.kept": { severity: "warn", match: WITHOUT_TIMEOUT, supersededBy: [] } },
  engineIssues: {},
  exports: ["Issue", "solve"],
  types: {},
};

const rule = (changes: Record<string, unknown> = {}): Rule =>
  Rule.parse({
    schema: "kzkt/rule@1",
    id: "retry.kept",
    severity: "warn",
    title: "Retry with no timeout",
    message: "This call retries and has no timeout.",
    meaning: "Each attempt can wait for a long time.",
    howToFix: "Set a timeout.",
    match: WITHOUT_TIMEOUT,
    ...changes,
  });

const findBroken = (rules: Rule[], changes: Partial<CurrentRegistry> = {}): string[] =>
  findBrokenPromises(RELEASED, {
    rules,
    renamedRuleIds: {},
    retiredRuleIds: new Set(),
    exportNames: ["Issue", "solve"],
    engineIssues: {},
    ...changes,
  });

describe("the registry against the last release", () => {
  it("holds the promise where nothing changed", () => {
    expect(findBroken([rule()])).toEqual([]);
  });

  describe("a rule that is new", () => {
    const added = (changes: Record<string, unknown> = {}): Rule[] => [
      rule(),
      rule({ id: "retry.added", ...changes }),
    ];

    it("needs `introducedIn`", () => {
      expect(findBroken(added())).toEqual([
        "rule `retry.added`: is new since kzkt 0.4.0. Add `introducedIn` with the version that ships it.",
      ]);
    });

    it("passes with the version that ships it", () => {
      expect(findBroken(added({ introducedIn: "0.5.0" }))).toEqual([]);
    });

    it("fails with the version of the release, which does not have the rule", () => {
      expect(findBroken(added({ introducedIn: "0.4.0" }))).toHaveLength(1);
    });
  });

  describe("a rule at a higher level", () => {
    it("needs `raisedIn`", () => {
      expect(findBroken([rule({ severity: "error" })])).toEqual([
        "rule `retry.kept`: the level went from warn to error since kzkt 0.4.0. Add `raisedIn` with the version that ships it and `from: warn`.",
      ]);
    });

    it("passes with the version that ships it and the level of the release", () => {
      const raisedIn = { version: "0.5.0", from: "warn" };

      expect(findBroken([rule({ severity: "error", raisedIn })])).toEqual([]);
    });

    it("fails with a `from` that is not the level of the release", () => {
      const raisedIn = { version: "0.5.0", from: "info" };

      expect(findBroken([rule({ severity: "error", raisedIn })])).toEqual([
        "rule `retry.kept`: `raisedIn.from` is info, and kzkt 0.4.0 has the rule at warn.",
      ]);
    });

    it("fails with the version of the release, which has the old level", () => {
      const raisedIn = { version: "0.4.0", from: "warn" };

      expect(findBroken([rule({ severity: "error", raisedIn })])).toHaveLength(1);
    });
  });

  describe("a rule with a matcher that changed", () => {
    it("needs `stricterIn`, or a reason why it finds no more", () => {
      const [problem, ...others] = findBroken([rule({ match: WITH_RETRY })]);

      expect(problem).toContain("rule `retry.kept`: `match` changed since kzkt 0.4.0.");
      expect(others).toEqual([]);
    });

    it("passes with the version that ships it and the matcher before", () => {
      const stricterIn = { version: "0.5.0", before: WITHOUT_TIMEOUT };

      expect(findBroken([rule({ match: WITH_RETRY, stricterIn })])).toEqual([]);
    });

    it("passes with a reason", () => {
      const notStricter = "The clause was renamed.";

      expect(findBroken([rule({ match: WITH_RETRY, notStricter })])).toEqual([]);
    });

    it("reads the same matcher with its keys in another order as no change", () => {
      const match = { where: { edge: { hasTimeout: false, hasRetry: true } }, kind: "edge" };

      expect(findBroken([rule({ match })])).toEqual([]);
    });
  });

  describe("a rule id that is gone", () => {
    it("needs a row in one of the two lists", () => {
      expect(findBroken([])).toEqual([
        "rule `retry.kept` of kzkt 0.4.0 is gone. Add a row to `RENAMED_RULE_IDS` or to `RETIRED_RULE_IDS`.",
      ]);
    });

    it("passes as a retired id", () => {
      expect(findBroken([], { retiredRuleIds: new Set(["retry.kept"]) })).toEqual([]);
    });

    it("passes as a renamed id, and the rule with the new id is not a new rule", () => {
      const renamedRuleIds = { "retry.kept": "retry.renamed" };

      expect(findBroken([rule({ id: "retry.renamed" })], { renamedRuleIds })).toEqual([]);
    });

    it("compares the rule with the new id against the rule that it was", () => {
      const renamedRuleIds = { "retry.kept": "retry.renamed" };
      const renamed = rule({ id: "retry.renamed", severity: "error" });

      expect(findBroken([renamed], { renamedRuleIds })).toEqual([
        "rule `retry.renamed`: the level went from warn to error since kzkt 0.4.0. Add `raisedIn` with the version that ships it and `from: warn`.",
      ]);
    });
  });

  describe("a rule that yields to an issue no more", () => {
    type Level = "info" | "warn" | "error";
    const REASON = "The other issue reports each of these places.";
    const NO_RECORD =
      "No record makes this change report for one version: keep the entry, or build the record first.";

    /** In this release `retry.kept` yields to the rule `retry.sharper` and to `solve.unsettled`. */
    const releasedWith = (unsettled: {
      severity: Level;
      isSwitchable: boolean;
    }): ReleasedSnapshot => ({
      ...RELEASED,
      rules: {
        "retry.kept": {
          severity: "warn",
          match: WITHOUT_TIMEOUT,
          supersededBy: ["retry.sharper", "solve.unsettled"],
        },
        "retry.sharper": { severity: "error", match: WITH_RETRY, supersededBy: [] },
      },
      engineIssues: { "solve.unsettled": unsettled },
    });
    const STAYS_ON = releasedWith({ severity: "error", isSwitchable: false });

    const findBrokenAfter = (
      released: ReleasedSnapshot,
      kept: Record<string, unknown>,
      changes: Partial<CurrentRegistry> = {},
    ): string[] =>
      findBrokenPromises(released, {
        rules: [rule(kept), rule({ id: "retry.sharper", severity: "error", match: WITH_RETRY })],
        renamedRuleIds: {},
        retiredRuleIds: new Set(),
        exportNames: ["Issue", "solve"],
        engineIssues: released.engineIssues,
        ...changes,
      });

    it("holds while each entry stays", () => {
      const supersededBy = ["solve.unsettled", "retry.sharper"];

      expect(findBrokenAfter(STAYS_ON, { supersededBy })).toEqual([]);
    });

    it("is refused where it yielded to a rule, because a team can ignore that rule", () => {
      const supersededBy = ["solve.unsettled"];
      const refusal = [
        `rule \`retry.kept\`: yields to \`retry.sharper\` no more, so it reports at more places. A team that ignores \`retry.sharper\` gets a build that fails with no warning. ${NO_RECORD}`,
      ];

      expect(findBrokenAfter(STAYS_ON, { supersededBy })).toEqual(refusal);
      expect(findBrokenAfter(STAYS_ON, { supersededBy, notStricter: REASON })).toEqual(refusal);
    });

    it("is refused where it yielded to an issue of the solver that a config can switch off", () => {
      const released = releasedWith({ severity: "error", isSwitchable: true });
      const supersededBy = ["retry.sharper"];

      expect(findBrokenAfter(released, { supersededBy, notStricter: REASON })).toEqual([
        `rule \`retry.kept\`: yields to \`solve.unsettled\` no more, so it reports at more places. A team that ignores \`solve.unsettled\` gets a build that fails with no warning. ${NO_RECORD}`,
      ]);
    });

    it("is refused where it yielded to an issue that stays on below it", () => {
      const released = releasedWith({ severity: "info", isSwitchable: false });
      const supersededBy = ["retry.sharper"];

      expect(findBrokenAfter(released, { supersededBy, notStricter: REASON })).toEqual([
        `rule \`retry.kept\`: yields to \`solve.unsettled\` no more, so it reports at more places. \`solve.unsettled\` is at info in kzkt 0.4.0, below this rule, so a build can fail where only that issue reported. ${NO_RECORD}`,
      ]);
    });

    it.each(["warn", "error"] as const)(
      "needs a reason where it yielded to an issue that stays on at %s, not below it",
      (severity) => {
        const released = releasedWith({ severity, isSwitchable: false });
        const supersededBy = ["retry.sharper"];

        expect(findBrokenAfter(released, { supersededBy })).toEqual([
          `rule \`retry.kept\`: yields to \`solve.unsettled\` no more, so it reports at more places. \`solve.unsettled\` stays on, at ${severity} in kzkt 0.4.0, so the place counted already. Add \`notStricter\` with the reason.`,
        ]);
        expect(findBrokenAfter(released, { supersededBy, notStricter: REASON })).toEqual([]);
      },
    );

    it("reads an entry under the new id of the other rule as the same entry", () => {
      const renamedRuleIds = { "retry.sharper": "retry.sharpest" };
      const rules = [
        rule({ supersededBy: ["retry.sharpest", "solve.unsettled"] }),
        rule({ id: "retry.sharpest", severity: "error", match: WITH_RETRY }),
      ];

      expect(findBrokenAfter(STAYS_ON, {}, { rules, renamedRuleIds })).toEqual([]);
    });
  });

  describe("an issue with no rule file", () => {
    type Level = "info" | "warn" | "error";
    const issue = (severity: Level): { severity: Level; isSwitchable: boolean } => ({
      severity,
      isSwitchable: true,
    });
    const released: ReleasedSnapshot = {
      ...RELEASED,
      engineIssues: { "file.kept": issue("warn") },
    };
    const findBrokenWith = (
      engineIssues: CurrentRegistry["engineIssues"],
      changes: Partial<CurrentRegistry> = {},
    ): string[] =>
      findBrokenPromises(released, {
        rules: [rule()],
        renamedRuleIds: {},
        retiredRuleIds: new Set(),
        exportNames: ["Issue", "solve"],
        engineIssues,
        ...changes,
      });

    it("holds the promise where nothing changed, and where the level went down", () => {
      expect(findBrokenWith({ "file.kept": issue("warn") })).toEqual([]);
      expect(findBrokenWith({ "file.kept": issue("info") })).toEqual([]);
    });

    it("cannot go up, because no record holds it back for one version", () => {
      expect(findBrokenWith({ "file.kept": issue("error") })).toEqual([
        "issue `file.kept`: the level went from warn to error since kzkt 0.4.0. An issue with no rule file has no record that holds it back for one version: keep the level.",
      ]);
    });

    it("cannot be new above info, and can be new at info", () => {
      const kept = { "file.kept": issue("warn") };

      expect(findBrokenWith({ ...kept, "file.added": issue("info") })).toEqual([]);
      expect(findBrokenWith({ ...kept, "file.added": issue("warn") })).toEqual([
        "issue `file.added` is new since kzkt 0.4.0, at warn. An issue with no rule file has no record that holds it back for one version: a new issue starts at info.",
      ]);
    });

    it("needs a row where its id is gone, because a config can name it", () => {
      expect(findBrokenWith({})).toEqual([
        "issue `file.kept` of kzkt 0.4.0 is gone, and a config can name it. Add a row to `RENAMED_RULE_IDS` or to `RETIRED_RULE_IDS`.",
      ]);
      expect(findBrokenWith({}, { retiredRuleIds: new Set(["file.kept"]) })).toEqual([]);
    });

    it("stays an issue that a config can switch off, because an `ignore` that worked must work", () => {
      const fixed = { severity: "warn", isSwitchable: false } as const;

      expect(findBrokenWith({ "file.kept": fixed })).toEqual([
        "issue `file.kept`: a config could switch it off in kzkt 0.4.0, and it cannot now. A config that ignores it would be refused: keep it as it was.",
      ]);
      expect(
        findBrokenPromises(
          { ...released, engineIssues: { "file.kept": fixed } },
          {
            rules: [rule()],
            renamedRuleIds: {},
            retiredRuleIds: new Set(),
            exportNames: ["Issue", "solve"],
            engineIssues: { "file.kept": issue("warn") },
          },
        ),
      ).toEqual([]);
    });

    it("is the same issue under a new id, at a level that cannot go up", () => {
      const renamedRuleIds = { "file.kept": "file.renamed" };

      expect(findBrokenWith({ "file.renamed": issue("warn") }, { renamedRuleIds })).toEqual([]);
      expect(findBrokenWith({ "file.renamed": issue("error") }, { renamedRuleIds })).toEqual([
        "issue `file.renamed`: the level went from warn to error since kzkt 0.4.0. An issue with no rule file has no record that holds it back for one version: keep the level.",
      ]);
    });
  });

  it("needs each export name of the release", () => {
    expect(findBroken([rule()], { exportNames: ["solve", "collectIssues"] })).toEqual([
      "the package exports `Issue` no more. Keep the name as an alias for one version.",
    ]);
  });

  describe("a record that no change stands behind", () => {
    it.each([
      ["a raise of a version before the release", { raisedIn: { version: "0.3.0", from: "info" } }],
      ["a raise that the release has already", { raisedIn: { version: "0.5.0", from: "info" } }],
      [
        "a wider matcher of a version before the release",
        { stricterIn: { version: "0.3.0", before: WITH_RETRY } },
      ],
      [
        "a wider matcher that the release has already",
        { stricterIn: { version: "0.5.0", before: WITH_RETRY } },
      ],
      ["a reason with no change behind it", { notStricter: "No change." }],
      ["a rule of the release that claims to be new after it", { introducedIn: "0.5.0" }],
    ])("fails: %s", (_name, changes) => {
      expect(findBroken([rule(changes)])).toHaveLength(1);
    });

    it.each([
      ["a raise", { raisedIn: { version: "0.4.0", from: "info" } }],
      ["a wider matcher", { stricterIn: { version: "0.4.0", before: WITH_RETRY } }],
      ["a new rule", { introducedIn: "0.4.0" }],
      ["a rule that was new long before", { introducedIn: "0.2.0" }],
    ])("passes: %s of the release itself, which is in its first version", (_name, changes) => {
      expect(findBroken([rule(changes)])).toEqual([]);
    });
  });
});

describe("the export names of a module", () => {
  it("reads values and types", () => {
    const source = 'export { solve, RULES } from "./a";\nexport type { Issue } from "./b";\n';

    expect(readExportNames(source)).toEqual(["Issue", "RULES", "solve"]);
  });

  it.each(['export * from "./a";', "export const solve = 1;", 'import { solve } from "./a";'])(
    "refuses a form that can hide a name: %s",
    (source) => {
      expect(() => readExportNames(source)).toThrow("reads only");
    },
  );
});

describe("the fields of the types that a module exports", () => {
  const FIXTURE = join(
    import.meta.dirname,
    "..",
    "tests",
    "fixtures",
    "exported-types",
    "index.ts",
  );

  it("reads each field that the module declares and a caller can name", () => {
    // Not there: a value, a type with no field, a private field, and the fields of `Error`.
    expect(readExportedTypeFields(FIXTURE)).toEqual({
      Order: ["id", "total"],
      OrderError: ["describe", "orderId"],
      Subject: ["id", "kind"],
    });
  });

  it("writes one line of types for each type", () => {
    const text = formatReleasedTypes({ ...RELEASED, types: { Issue: ["ruleId", "severity"] } });

    expect(text).toContain('import type { Issue } from "../packages/kzkt/src/index";');
    expect(text).toContain('  Has<Issue, "ruleId" | "severity">,');
  });

  it("does not compile for a field that the type does not have", () => {
    interface Order {
      id: string;
    }
    const kept: Has<Order, "id"> = "id";
    // @ts-expect-error -- `total` is not a field of `Order`. A directive with no error fails the typecheck too.
    const gone: Has<Order, "total"> = "total";

    expect([kept, gone]).toEqual(["id", "total"]);
  });
});

describe("a run of the script", () => {
  it("is refused for the version that the snapshot has, because it would compare today with today", () => {
    expect(() => {
      assertNotYetWritten(RELEASED, "0.4.0");
    }).toThrow("The snapshot of kzkt 0.4.0 exists. Change the version of the package first");
  });

  it.each(["0.4.1", "0.5.0"])("writes for the next version: %s", (packageVersion) => {
    expect(() => {
      assertNotYetWritten(RELEASED, packageVersion);
    }).not.toThrow();
  });
});

describe("the registry of today", () => {
  const released = readReleasedSnapshot();

  it("holds the promise against the last release", () => {
    expect(findBrokenPromises(released, readCurrentRegistry())).toEqual([]);
  });

  it("has the snapshot and the design files of the version of the package", () => {
    // The commit of a release changes the version, and runs the script in the same commit.
    const version = readPackageVersion();

    expect(released.version).toBe(version);
    expect(
      existsSync(join(import.meta.dirname, "..", "tests", "format", "released", version)),
    ).toBe(true);
  });

  it("has the fields of the release as types, as the snapshot states them", () => {
    expect(readFileSync(RELEASED_TYPES_PATH, "utf8")).toBe(formatReleasedTypes(released));
    expect(released.types.Issue).toContain("ruleId");
    expect(released.types.Rule).toContain("severity");
  });

  it("has a snapshot with rules, levels and exports, so the comparison is not empty", () => {
    expect(Object.keys(released.rules).length).toBeGreaterThan(20);
    expect(released.rules["retry.storm"]?.supersededBy).toContain("solve.did-not-converge");
    expect(released.engineIssues["solve.did-not-converge"]).toEqual({
      severity: "error",
      isSwitchable: false,
    });
    expect(released.engineIssues["file.unread-key"]).toEqual({
      severity: "info",
      isSwitchable: true,
    });
    expect(released.exports).toContain("solve");
  });
});
