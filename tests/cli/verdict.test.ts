import { formatIssueCount } from "kzkt/cli/issue-groups";
import { run } from "kzkt/cli/main";
import { type Annotation, formatReport, type Report } from "kzkt/cli/reporters";
import { type FailOnSource, readVerdict } from "kzkt/cli/verdict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { FailOn } from "kzkt/cli/config";
import type { Severity } from "kzkt/registry/rule";

/** The last line of `check`: the verdict first, then the one reason that decided it. */

const annotation = (
  severity: Severity,
  ruleId: string,
  changes: Partial<Annotation> = {},
): Annotation => ({
  file: "a.design.yaml",
  line: 1,
  severity,
  ruleId,
  title: ruleId,
  message: ruleId,
  profile: undefined,
  ...changes,
});

const reportOf = (
  annotations: Annotation[],
  rejected: Report["rejected"] = [],
  engine = "0.5.0",
): Report => ({
  annotations,
  rejected,
  designCount: 1,
  versions: { engine, registry: "r", rules: "r" },
});

interface Case {
  failOn?: FailOn;
  failOnSource?: FailOnSource;
  unreadCount?: number;
  unsupportedCount?: number;
}

const read = (report: Report, changes: Case = {}) =>
  readVerdict({
    report,
    failOn: changes.failOn ?? "error",
    failOnSource: changes.failOnSource ?? "default",
    unreadCount: changes.unreadCount ?? 0,
    unsupportedCount: changes.unsupportedCount ?? 0,
  });

const error = annotation("error", "a.error");
const warning = annotation("warn", "a.warning");
const rejected = [{ file: "b.design.yaml", reason: "no workload" }];

const newIn = { change: "new-rule", since: "0.5.0", blocksFrom: "0.6.0" } as const;
const raisedFromWarning = {
  change: "higher-level",
  since: "0.5.0",
  blocksFrom: "0.6.0",
  levelBefore: "warn",
} as const;

describe("a check that fails", () => {
  it.each([
    ["default", "failOn is error (the default). Set it in kzkt.config.yaml."],
    ["config", "failOn is error in kzkt.config.yaml."],
    ["flag", "failOn is error (--fail-on)."],
  ] as const)("names the errors, and failOn from the %s", (failOnSource, reason) => {
    const verdict = read(reportOf([error, annotation("error", "b.error"), warning]), {
      failOnSource,
    });

    expect(verdict).toEqual({
      isFailing: true,
      line: `The check fails on 2 errors: ${reason}`,
    });
  });

  it("names the config file where it states the level of each issue that blocks", () => {
    const fromConfig = annotation("error", "a.warning", { ruleSeverity: "warn" });

    expect(read(reportOf([fromConfig])).line).toBe(
      "The check fails on 1 error, set in kzkt.config.yaml.",
    );
    expect(read(reportOf([fromConfig, warning])).line).toBe(
      "The check fails on 1 error, set in kzkt.config.yaml.",
    );
    expect(
      read(reportOf([fromConfig, annotation("warn", "b.note", { ruleSeverity: "info" })]), {
        failOn: "warn",
      }).line,
    ).toBe("The check fails on 1 error and 1 warning, set in kzkt.config.yaml.");
  });

  it("is about failOn where the config file states the level of one error of two", () => {
    const fromConfig = annotation("error", "a.warning", { ruleSeverity: "warn" });

    expect(read(reportOf([fromConfig, error])).line).toBe(
      "The check fails on 2 errors: failOn is error (the default). Set it in kzkt.config.yaml.",
    );
  });

  it("names both levels where failOn is warn", () => {
    expect(read(reportOf([error, warning]), { failOn: "warn", failOnSource: "config" }).line).toBe(
      "The check fails on 1 error and 1 warning: failOn is warn in kzkt.config.yaml.",
    );
  });

  it("says that a file was not checked, also where failOn is never", () => {
    expect(read(reportOf([], rejected), { failOn: "never" })).toEqual({
      isFailing: true,
      line: "The check fails: 1 file was not checked.",
    });
  });

  it("counts the issues that block beside a file that was not checked", () => {
    expect(read(reportOf([error, annotation("error", "b.error")], rejected)).line).toBe(
      "The check fails: 2 issues block, and 1 file was not checked.",
    );
  });

  it("gives no verdict on a file from a newer kzkt", () => {
    expect(read(reportOf([], rejected), { unsupportedCount: 1 }).line).toBe(
      "No verdict: this file needs a newer kzkt.",
    );
  });
});

describe("a check that passes", () => {
  it.each([
    ["config", "The check passes: failOn is never."],
    ["flag", "The check passes: failOn is never (--fail-on)."],
  ] as const)("says that failOn is never, from the %s", (failOnSource, line) => {
    expect(read(reportOf([error]), { failOn: "never", failOnSource }).line).toBe(line);
  });

  it("says that an error of a new rule does not block yet", () => {
    const held = annotation("error", "a.new", { stricter: newIn });

    expect(read(reportOf([held, warning]))).toEqual({
      isFailing: false,
      line: "The check passes: 1 error is new in kzkt 0.5.0 and does not block yet.",
    });
  });

  it("says that a raised rule was a warning before", () => {
    const held = annotation("error", "a.raised", { stricter: raisedFromWarning });

    expect(read(reportOf([held])).line).toBe(
      "The check passes: 1 error was a warning before kzkt 0.5.0 and does not block yet.",
    );
  });

  it("says one thing of rules that got stricter in two ways", () => {
    const report = reportOf([
      annotation("error", "a.new", { stricter: newIn }),
      annotation("error", "a.raised", { stricter: raisedFromWarning }),
    ]);

    expect(read(report).line).toBe(
      "The check passes: 2 errors do not block yet: kzkt 0.5.0 made their rules stricter.",
    );
  });

  it.each([
    [annotation("error", "a.error", { isIgnoredByConfig: true }), " in kzkt.config.yaml"],
    [annotation("error", "a.error", { isIgnored: true }), " in the design"],
  ])("says where an error is ignored", (ignored, where) => {
    expect(read(reportOf([ignored])).line).toBe(`The check passes: 1 error is ignored${where}.`);
  });

  it.each([
    ["default", "failOn is error (the default). Set it in kzkt.config.yaml."],
    ["config", "failOn is error in kzkt.config.yaml."],
    ["flag", "failOn is error (--fail-on)."],
  ] as const)("names failOn from the %s where only lower levels are there", (source, reason) => {
    const verdict = read(reportOf([warning, annotation("info", "a.note")]), {
      failOnSource: source,
    });

    expect(verdict.line).toBe(`The check passes: ${reason}`);
  });

  it.each([
    [[annotation("info", "a.error", { ruleSeverity: "error" })], "1 error is a note"],
    [
      [
        annotation("warn", "a.error", { ruleSeverity: "error" }),
        annotation("warn", "b.error", { ruleSeverity: "error" }),
      ],
      "2 errors are warnings",
    ],
  ])("says that the config file holds an error below the level that fails", (lowered, what) => {
    expect(read(reportOf(lowered)).line).toBe(`The check passes: ${what} in kzkt.config.yaml.`);
  });

  it("says a warning too where failOn is warn", () => {
    const report = reportOf([
      annotation("info", "a.error", { ruleSeverity: "error" }),
      annotation("info", "a.warning", { ruleSeverity: "warn" }),
    ]);

    expect(read(report, { failOn: "warn" }).line).toBe(
      "The check passes: 1 error and 1 warning are notes in kzkt.config.yaml.",
    );
  });

  it("is about failOn where the config file holds two errors at two levels", () => {
    const report = reportOf([
      annotation("info", "a.error", { ruleSeverity: "error" }),
      annotation("warn", "b.error", { ruleSeverity: "error" }),
    ]);

    expect(read(report).line).toBe(
      "The check passes: failOn is error (the default). Set it in kzkt.config.yaml.",
    );
  });

  it("says nothing of the config file for a level that it raised and that does not fail", () => {
    const raised = annotation("warn", "a.note", { ruleSeverity: "info" });

    expect(read(reportOf([raised])).line).toBe(
      "The check passes: failOn is error (the default). Set it in kzkt.config.yaml.",
    );
  });

  it("says that there is nothing to report", () => {
    expect(read(reportOf([])).line).toBe("The check passes: nothing to report.");
  });
});

describe("a file that was not read", () => {
  it("is in the line of a check that passes, so that the line does not read as whole", () => {
    expect(read(reportOf([]), { unreadCount: 1 })).toEqual({
      isFailing: false,
      line: "The check passes: nothing to report. 1 file was not read.",
    });
  });

  it("is in the line of a check that fails for another reason", () => {
    expect(read(reportOf([error]), { unreadCount: 2 }).line).toMatch(
      /^The check fails on 1 error: .* 2 files were not read\.$/,
    );
  });

  it.each(["0.6.0", "0.7.2", "1.0.0"])("fails the check from 0.6.0, as %s is", (engine) => {
    expect(read(reportOf([], [], engine), { unreadCount: 1 })).toEqual({
      isFailing: true,
      line: "The check fails: 1 file was not read.",
    });
  });

  it("fails beside a file that was not checked", () => {
    expect(read(reportOf([error], rejected, "0.6.0"), { unreadCount: 1 }).line).toBe(
      "The check fails: 1 issue blocks, and 1 file was not checked, and 1 file was not read.",
    );
  });
});

describe("what the report counts", () => {
  it.each([
    [[], ""],
    [[warning], "1 warning."],
    [[error, annotation("error", "b.error")], "2 errors."],
    [[error, annotation("error", "b.error"), warning], "3 issues: 2 errors, 1 warning."],
    [[annotation("info", "a.note", { isIgnored: true })], ""],
  ])("by level: %#", (annotations, counted) => {
    expect(formatIssueCount(reportOf(annotations))).toBe(counted);
  });

  it("stands above the verdict, which stands above the versions", () => {
    const written = formatReport(reportOf([warning]), "human", undefined, "The verdict.");

    expect(written).toContain("1 design read. 1 warning.\nThe verdict.\nkzkt 0.5.0  ");
  });
});

describe("`kzkt check`", () => {
  const CHECKOUT = readFileSync(
    join(import.meta.dirname, "..", "format", "golden", "checkout.fan-out.design.yaml"),
    "utf8",
  );
  const sandbox = { repo: "", cwd: "" };

  const check = (...flags: string[]) => {
    const output: string[] = [];
    const code = run(["check", ...flags], (text) => {
      output.push(text);
    });
    // The verdict wraps at 80 columns, so a line break reads as a space.
    return { code, output: output.join("").replaceAll("\n", " ") };
  };

  beforeEach(() => {
    sandbox.repo = mkdtempSync(join(tmpdir(), "kzkt-verdict-"));
    sandbox.cwd = process.cwd();
    process.chdir(sandbox.repo);
    mkdirSync("infra");
    writeFileSync("infra/checkout.design.yaml", CHECKOUT, "utf8");
  });

  afterEach(() => {
    process.chdir(sandbox.cwd);
    rmSync(sandbox.repo, { recursive: true, force: true });
  });

  it("reads the source of failOn from the flag, the config and the default", () => {
    expect(check("--format=human").output).toContain("(the default)");
    writeFileSync("kzkt.config.yaml", "failOn: warn\n", "utf8");
    expect(check("--format=human").output).toContain("failOn is warn in kzkt.config.yaml.");
    expect(check("--format=human", "--fail-on=warn").output).toContain("(--fail-on)");
  });

  it("puts the verdict in the log under GitHub", () => {
    const { code, output } = check("--format=github", "--fail-on=never");

    expect(code).toBe(0);
    expect(output).toContain("kzkt: The check passes: failOn is never (--fail-on). ");
  });
});
