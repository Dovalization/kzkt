import { checkDesign } from "kzkt/cli/check";
import { run } from "kzkt/cli/main";
import { formatReport, toReport } from "kzkt/cli/reporters";
import { getCountedSeverity } from "kzkt/cli/stricter";
import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES_VERSION } from "kzkt/registry/loader";
import { Rule } from "kzkt/registry/rule";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Report } from "kzkt/cli/reporters";
import type { Severity } from "kzkt/registry/rule";

/**
 * A rule that gets stricter only reports in its first version.
 *
 * The rules here are made for the test, because which rule of the registry is new, raised or
 * stricter changes with each version. Each is about two nodes of the checkout design: the cache
 * `history` and the SQL store `ledger`.
 */

const registry = vi.hoisted(() => ({ rules: [] as unknown[] }));

vi.mock("kzkt/registry/loader", async () => ({
  ...(await vi.importActual("kzkt/registry/loader")),
  get RULES() {
    return registry.rules;
  },
}));

const CHECKOUT = readFileSync(
  join(import.meta.dirname, "..", "format", "golden", "checkout.fan-out.design.yaml"),
  "utf8",
);

const CACHE_AND_SQL_STORE = {
  kind: "node",
  where: { node: { component: ["cache", "sql-store"] } },
};
const SQL_STORE = { kind: "node", where: { node: { component: "sql-store" } } };

const storeRule = (changes: Record<string, unknown>): Rule =>
  Rule.parse({
    schema: "kzkt/rule@1",
    id: "test.store",
    severity: "error",
    title: "A store",
    message: "This node is a store.",
    meaning: "A rule for a test.",
    howToFix: "Do nothing.",
    match: CACHE_AND_SQL_STORE,
    ...changes,
  });

const reportAt = (engine: string, rule: Rule): Report => {
  const outcome = checkDesign(
    { design: { designPath: "kzkt/checkout.design.yaml" }, designText: CHECKOUT },
    { components: COMPONENT_REGISTRY, rules: [rule] },
  );
  return toReport(
    [outcome],
    () => undefined,
    { engine, registry: REGISTRY_VERSION, rules: RULES_VERSION },
    [rule],
  );
};

/** For each place of the test rule: the level that it counts at, or "none". */
const countedLevels = (report: Report): Record<string, Severity | "none"> =>
  Object.fromEntries(
    report.annotations
      .filter((each) => each.ruleId === "test.store")
      .map((each) => [each.placeId, getCountedSeverity(each) ?? "none"]),
  );

/** A wrapped line break and its indent read as one space. */
const asProse = (text: string): string => text.replaceAll(/\n */g, " ");

const FORMATS = ["human", "github", "sarif"] as const;

describe("a rule that is new in the running version", () => {
  const rule = storeRule({ introducedIn: "0.5.0" });

  it("counts at no place", () => {
    expect(countedLevels(reportAt("0.5.0", rule))).toEqual({ history: "none", ledger: "none" });
  });

  // The GitHub format has the rule id between the message and the note.
  it.each(FORMATS)("names the version that can block, in the %s format", (format) => {
    expect(asProse(formatReport(reportAt("0.5.0", rule), format))).toContain(
      " — new in kzkt 0.5.0, can block from kzkt 0.6.0",
    );
  });

  it("stays in its first version through a patch", () => {
    const report = reportAt("0.5.1", rule);

    expect(countedLevels(report)).toEqual({ history: "none", ledger: "none" });
    expect(asProse(formatReport(report, "human"))).toContain(
      "new in kzkt 0.5.0, can block from kzkt 0.6.0",
    );
  });

  it("counts at its own level from the next version, and says nothing more", () => {
    const report = reportAt("0.6.0", rule);

    expect(countedLevels(report)).toEqual({ history: "error", ledger: "error" });
    expect(formatReport(report, "human")).not.toContain("can block from");
  });
});

describe("a rule at a higher level in the running version", () => {
  const rule = storeRule({ raisedIn: { version: "0.5.0", from: "warn" } });

  it("is printed at the new level and counts at the level before", () => {
    const report = reportAt("0.5.0", rule);

    expect(report.annotations.map((each) => each.severity)).toEqual(["error", "error"]);
    expect(countedLevels(report)).toEqual({ history: "warn", ledger: "warn" });
  });

  it.each(FORMATS)("names both levels, in the %s format", (format) => {
    expect(asProse(formatReport(reportAt("0.5.0", rule), format))).toContain(
      " — a warning before kzkt 0.5.0, counts as an error from kzkt 0.6.0",
    );
  });

  it("counts at the new level from the next version", () => {
    expect(countedLevels(reportAt("0.6.0", rule))).toEqual({ history: "error", ledger: "error" });
  });
});

describe("a rule that finds more in the running version", () => {
  const rule = storeRule({ stricterIn: { version: "0.5.0", before: SQL_STORE } });

  it("counts where the matcher before finds the place, and not where only the new one does", () => {
    expect(countedLevels(reportAt("0.5.0", rule))).toEqual({ history: "none", ledger: "error" });
  });

  it("reports the two kinds of place apart, and the note is on the new one only", () => {
    const human = asProse(formatReport(reportAt("0.5.0", rule), "human"));

    expect(human.match(/A store \(test\.store\)/g)).toHaveLength(2);
    expect(
      human.match(/the rule finds more since kzkt 0\.5\.0, can block here from kzkt 0\.6\.0/g),
    ).toHaveLength(1);
  });

  it("counts at each place from the next version", () => {
    expect(countedLevels(reportAt("0.6.0", rule))).toEqual({ history: "error", ledger: "error" });
  });

  it("counts a new place at no level when the rule also went up", () => {
    const both = storeRule({
      stricterIn: { version: "0.5.0", before: SQL_STORE },
      raisedIn: { version: "0.5.0", from: "warn" },
    });

    expect(countedLevels(reportAt("0.5.0", both))).toEqual({ history: "none", ledger: "warn" });
  });
});

describe("kzkt check, with a rule that the running version made stricter", () => {
  const OK = 0;
  const FOUND = 1;

  const sandbox = { repo: "", cwd: "" };
  const output: string[] = [];
  const write = (text: string) => {
    output.push(text);
  };

  /** The command's own version, so that the test holds in each version. */
  const readRunningVersion = (): string => {
    const lines: string[] = [];
    run(["--version"], (text) => lines.push(text));
    return /^kzkt (\S+)/.exec(lines.join(""))?.[1] ?? "";
  };

  const check = (failOn: "error" | "warn", rules: readonly Rule[]): number => {
    registry.rules = [...rules];
    return run(["check", `--fail-on=${failOn}`, "--format=human"], write);
  };

  beforeEach(() => {
    sandbox.repo = mkdtempSync(join(tmpdir(), "kzkt-stricter-"));
    sandbox.cwd = process.cwd();
    mkdirSync(join(sandbox.repo, "kzkt"));
    writeFileSync(join(sandbox.repo, "kzkt", "checkout.design.yaml"), CHECKOUT, "utf8");
    process.chdir(sandbox.repo);
    output.length = 0;
  });

  afterEach(() => {
    process.chdir(sandbox.cwd);
    rmSync(sandbox.repo, { recursive: true, force: true });
  });

  it("passes with no rule, so the rule of each test decides", () => {
    expect(check("warn", [])).toBe(OK);
  });

  it("fails on the rule when no version made it stricter", () => {
    expect(check("error", [storeRule({})])).toBe(FOUND);
  });

  it("blocks a raised rule at its old level only", () => {
    const raised = storeRule({ raisedIn: { version: readRunningVersion(), from: "warn" } });

    expect(check("error", [raised])).toBe(OK);
    expect(output.join("")).toContain("error  A store (test.store)");
    expect(check("warn", [raised])).toBe(FOUND);
  });

  it("blocks where the matcher before finds the place", () => {
    const stricter = storeRule({
      stricterIn: { version: readRunningVersion(), before: SQL_STORE },
    });

    expect(check("error", [stricter])).toBe(FOUND);
  });

  it("only reports where the new matcher alone finds the place", () => {
    const stricter = storeRule({
      match: { kind: "node", where: { node: { component: "cache" } } },
      stricterIn: { version: readRunningVersion(), before: SQL_STORE },
    });

    expect(check("error", [stricter])).toBe(OK);
    expect(output.join("")).toContain("(test.store)");
  });

  it("only reports a rule that is new", () => {
    expect(check("error", [storeRule({ introducedIn: readRunningVersion() })])).toBe(OK);
  });
});
