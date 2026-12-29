import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { Rule } from "../packages/kzkt/src/registry/rule";
import {
  findBrokenPromises,
  readCurrentRegistry,
  readExportNames,
  readPackageVersion,
  readReleasedSnapshot,
} from "./upgrade-promise";

import type { CurrentRegistry, ReleasedSnapshot } from "./upgrade-promise";

/**
 * The upgrade promise, held by a machine: what changed in the registry since the last release
 * says so in the rule file, or the check fails.
 */

const WITHOUT_TIMEOUT = { kind: "edge", where: { edge: { hasRetry: true, hasTimeout: false } } };
const WITH_RETRY = { kind: "edge", where: { edge: { hasRetry: true } } };

/** The release of the tests: kzkt 0.4.0, with one rule at `warn` and two exports. */
const RELEASED: ReleasedSnapshot = {
  version: "0.4.0",
  rules: { "retry.kept": { severity: "warn", match: WITHOUT_TIMEOUT } },
  exports: ["Issue", "solve"],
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
      ["a reason for a matcher that did not change", { notStricter: "No change." }],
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

  it("has a snapshot with rules and exports, so the comparison is not empty", () => {
    expect(Object.keys(released.rules).length).toBeGreaterThan(20);
    expect(released.exports).toContain("solve");
  });
});
