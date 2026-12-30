import { checkDesign } from "kzkt/cli/check";
import { run } from "kzkt/cli/main";
import { toReport } from "kzkt/cli/reporters";
import { getCountedSeverity } from "kzkt/cli/stricter";
import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES_VERSION } from "kzkt/registry/loader";
import { RENAMED_RULE_IDS } from "kzkt/registry/renamed-rule-ids";
import { Rule } from "kzkt/registry/rule";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Severity } from "kzkt/registry/rule";

/**
 * `rules` in kzkt.config.yaml states the level of a rule, and `check` counts the issue at it.
 *
 * The rules here are made for the test. Each is about one node of the checkout design: the SQL
 * store `ledger`, or the cache `history`.
 */

/** The rule list that the command reads, which each test sets. */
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

const SQL_STORE = { kind: "node", where: { node: { component: "sql-store" } } };
const CACHE = { kind: "node", where: { node: { component: "cache" } } };

const storeRule = (severity: Severity, changes: Record<string, unknown> = {}): Rule =>
  Rule.parse({
    schema: "kzkt/rule@1",
    id: "test.store",
    severity,
    title: "A store",
    message: "This node is a store.",
    meaning: "A rule for a test.",
    howToFix: "Do nothing.",
    match: SQL_STORE,
    ...changes,
  });

const cacheRule = (severity: Severity): Rule =>
  storeRule(severity, {
    id: "test.cache",
    title: "A cache",
    message: "This node is a cache.",
    match: CACHE,
  });

/** What the running version did to the rule of a row. */
type Change = "nothing" | "new" | "raised from a warning" | "finds a new place";

const changeRule = (severity: Severity, change: Change, version: string): Rule => {
  if (change === "new") return storeRule(severity, { introducedIn: version });
  if (change === "raised from a warning") {
    return storeRule(severity, { raisedIn: { version, from: "warn" } });
  }
  // The rule found the cache before, so the SQL store is a new place.
  if (change === "finds a new place") {
    return storeRule(severity, { stricterIn: { version, before: CACHE } });
  }
  return storeRule(severity);
};

const DESIGN_IGNORE = "ignore:\n  - rule: test.store\n    at: ledger\n";
const FAIL_ONS = ["error", "warn", "never"] as const;

type Outcome = "fails" | "passes";

interface Row {
  severity: Severity;
  change: Change;
  /** What kzkt.config.yaml says about the rule. Empty: nothing. */
  config: "" | "rules: error" | "rules: warn" | "rules: note" | "ignore";
  isIgnoredInDesign?: true;
  /** For `failOn` at `error`, at `warn` and at `never`. */
  outcomes: readonly [Outcome, Outcome, Outcome];
}

const NEVER: Row["outcomes"] = ["passes", "passes", "passes"];
const AS_WARNING: Row["outcomes"] = ["passes", "fails", "passes"];
const AS_ERROR: Row["outcomes"] = ["fails", "fails", "passes"];

const ROWS: readonly Row[] = [
  { severity: "error", change: "nothing", config: "", outcomes: AS_ERROR },
  { severity: "error", change: "nothing", config: "rules: error", outcomes: AS_ERROR },
  { severity: "error", change: "nothing", config: "rules: warn", outcomes: AS_WARNING },
  { severity: "error", change: "nothing", config: "rules: note", outcomes: NEVER },
  { severity: "error", change: "nothing", config: "ignore", outcomes: NEVER },
  { severity: "warn", change: "nothing", config: "", outcomes: AS_WARNING },
  { severity: "warn", change: "nothing", config: "rules: error", outcomes: AS_ERROR },
  { severity: "warn", change: "nothing", config: "rules: warn", outcomes: AS_WARNING },
  { severity: "warn", change: "nothing", config: "rules: note", outcomes: NEVER },
  { severity: "warn", change: "nothing", config: "ignore", outcomes: NEVER },
  { severity: "info", change: "nothing", config: "", outcomes: NEVER },
  { severity: "info", change: "nothing", config: "rules: error", outcomes: AS_ERROR },
  { severity: "info", change: "nothing", config: "rules: warn", outcomes: AS_WARNING },
  { severity: "error", change: "new", config: "", outcomes: NEVER },
  { severity: "error", change: "new", config: "rules: error", outcomes: AS_ERROR },
  { severity: "error", change: "new", config: "rules: warn", outcomes: AS_WARNING },
  { severity: "error", change: "new", config: "rules: note", outcomes: NEVER },
  { severity: "error", change: "new", config: "ignore", outcomes: NEVER },
  { severity: "error", change: "raised from a warning", config: "", outcomes: AS_WARNING },
  {
    severity: "error",
    change: "raised from a warning",
    config: "rules: warn",
    outcomes: AS_WARNING,
  },
  {
    severity: "error",
    change: "raised from a warning",
    config: "rules: error",
    outcomes: AS_ERROR,
  },
  { severity: "error", change: "raised from a warning", config: "rules: note", outcomes: NEVER },
  { severity: "error", change: "finds a new place", config: "", outcomes: NEVER },
  { severity: "error", change: "finds a new place", config: "rules: error", outcomes: AS_ERROR },
  { severity: "error", change: "finds a new place", config: "rules: warn", outcomes: AS_WARNING },
  {
    severity: "error",
    change: "nothing",
    config: "rules: error",
    isIgnoredInDesign: true,
    outcomes: NEVER,
  },
  {
    severity: "warn",
    change: "nothing",
    config: "rules: error",
    isIgnoredInDesign: true,
    outcomes: NEVER,
  },
  {
    severity: "error",
    change: "new",
    config: "rules: error",
    isIgnoredInDesign: true,
    outcomes: NEVER,
  },
];

const toConfigText = (config: Row["config"], ruleId = "test.store"): string => {
  if (config === "") return "";
  if (config === "ignore") return `ignore:\n  - ${ruleId}\n`;
  return `rules:\n  ${ruleId}: ${config.replace("rules: ", "")}\n`;
};

/** A wrapped line break and its indent read as one space. */
const asProse = (text: string): string => text.replaceAll(/\n */g, " ");

describe("kzkt check, with a level for a rule in kzkt.config.yaml", () => {
  const OK = 0;
  const FOUND = 1;

  const sandbox = { repo: "", cwd: "" };
  const output: string[] = [];
  const errors: string[] = [];

  const writeConfig = (text: string) => {
    writeFileSync(join(sandbox.repo, "kzkt.config.yaml"), text, "utf8");
  };
  const ignoreInDesign = () => {
    writeFileSync(
      join(sandbox.repo, "kzkt", "checkout.design.yaml"),
      CHECKOUT.replace("\nnodes:\n", `\n${DESIGN_IGNORE}nodes:\n`),
    );
  };

  /** The command's own version, so that the test holds in each version. */
  const readRunningVersion = (): string => {
    const lines: string[] = [];
    run(["--version"], (text) => lines.push(text));
    return /^kzkt (\S+)/.exec(lines.join(""))?.[1] ?? "";
  };

  const check = (rules: readonly Rule[], ...flags: string[]): number => {
    registry.rules = [...rules];
    output.length = 0;
    errors.length = 0;
    return run(["check", ...flags], (text) => output.push(text), {
      writeError: (text) => errors.push(text),
    });
  };
  const written = (): string => asProse(output.join(""));
  const lastLine = (): string =>
    /The check (?:passes|fails)[^\n]*(?:\n(?!kzkt )[^\n]+)*/.exec(output.join(""))?.[0] ?? "";

  beforeEach(() => {
    sandbox.repo = mkdtempSync(join(tmpdir(), "kzkt-levels-"));
    sandbox.cwd = process.cwd();
    mkdirSync(join(sandbox.repo, "kzkt"));
    writeFileSync(join(sandbox.repo, "kzkt", "checkout.design.yaml"), CHECKOUT, "utf8");
    process.chdir(sandbox.repo);
  });

  afterEach(() => {
    process.chdir(sandbox.cwd);
    rmSync(sandbox.repo, { recursive: true, force: true });
  });

  it("passes with no rule, so the rule of each test decides", () => {
    expect(check([], "--fail-on=warn")).toBe(OK);
  });

  describe.each(ROWS)(
    "a rule at $severity ($change), config: '$config', ignored in the design: $isIgnoredInDesign",
    ({ severity, change, config, isIgnoredInDesign, outcomes }) => {
      it.each(FAIL_ONS.map((failOn, index) => ({ failOn, outcome: outcomes[index] })))(
        "$outcome with failOn at $failOn",
        ({ failOn, outcome }) => {
          writeConfig(toConfigText(config));
          if (isIgnoredInDesign) ignoreInDesign();
          const rule = changeRule(severity, change, readRunningVersion());

          const exitCode = check([rule], `--fail-on=${failOn}`, "--format=human");

          expect(written()).toContain("(test.store)");
          expect(exitCode).toBe(outcome === "fails" ? FOUND : OK);
        },
      );
    },
  );

  describe("the issue in each format", () => {
    it("is at the level of the config file, with the mark and no note of the first version", () => {
      writeConfig(toConfigText("rules: warn"));
      const rule = changeRule("error", "new", readRunningVersion());

      check([rule], "--format=human");
      expect(written()).toContain("warn   A store (test.store) (warning in kzkt.config.yaml)");
      expect(written()).toContain("1 design read. 1 warning.");
      expect(written()).not.toContain("new in kzkt");

      check([rule], "--format=github");
      expect(output.join("")).toContain(
        "title=A store::This node is a store. (test.store) (warning in kzkt.config.yaml)\n",
      );
      expect(output.join("")).toMatch(/^::warning file=/m);

      check([rule], "--format=sarif");
      const [result] = (
        JSON.parse(output.join("")) as {
          runs: { results: { level: string; message: { text: string } }[] }[];
        }
      ).runs.flatMap((each) => each.results);
      expect(result).toMatchObject({
        level: "warning",
        message: { text: "This node is a store. (warning in kzkt.config.yaml)" },
      });
    });

    it.each([
      ["rules: error", "error", "error  A store (test.store)"],
      ["rules: note", "info", "note   A store (test.store)"],
    ] as const)("has no mark for `%s` where the rule is that already", (config, severity, line) => {
      writeConfig(toConfigText(config));

      check([storeRule(severity)], "--format=human");

      expect(written()).toContain(line);
      expect(written()).not.toContain("in kzkt.config.yaml)");
    });

    it("has the mark where the line makes a rule count that only reports in this version", () => {
      writeConfig(toConfigText("rules: error"));
      const rule = changeRule("error", "new", readRunningVersion());

      expect(check([rule], "--format=human")).toBe(FOUND);

      expect(written()).toContain("error  A store (test.store) (error in kzkt.config.yaml)");
      expect(written()).not.toContain("new in kzkt");
      expect(lastLine()).toBe("The check fails on 1 error, set in kzkt.config.yaml.");
    });

    it("stays at the level of the rule where `ignore` names it, with a mark of its own", () => {
      writeConfig(toConfigText("ignore"));
      const rule = changeRule("error", "new", readRunningVersion());

      expect(check([rule], "--format=human")).toBe(OK);
      expect(written()).toContain("error  A store (test.store) (ignored in kzkt.config.yaml)");
      expect(written()).not.toContain("new in kzkt");
      expect(lastLine()).toBe("The check passes: 1 error is ignored in kzkt.config.yaml.");

      check([rule], "--format=github");
      expect(output.join("")).toMatch(
        /^::error file=[^\n]*\(test\.store\) \(ignored in kzkt\.config\.yaml\)$/m,
      );

      check([rule], "--format=sarif");
      expect(output.join("")).toContain('"level": "error"');
      expect(output.join("")).toContain("This node is a store. (ignored in kzkt.config.yaml)");
    });

    it("has the two marks where the design ignores a place of a rule with a level", () => {
      writeConfig(toConfigText("rules: error"));
      ignoreInDesign();

      expect(check([storeRule("warn")], "--format=human")).toBe(OK);

      expect(written()).toContain(
        "error  A store (test.store) (error in kzkt.config.yaml) (ignored in the design)",
      );
      expect(lastLine()).toBe("The check passes: 1 error is ignored in the design.");
    });

    it("goes after a warning where the config file makes an error a note", () => {
      writeConfig(toConfigText("rules: note"));

      check([storeRule("error"), cacheRule("warn")], "--format=human");

      expect(written()).toMatch(/warn {3}A cache \(test\.cache\).*note {3}A store \(test\.store\)/);
    });
  });

  describe("the last line", () => {
    it("names the config file where the level of each error comes from it", () => {
      const rules = [storeRule("warn"), cacheRule("info")];
      writeConfig(toConfigText("rules: error"));

      expect(check(rules)).toBe(FOUND);
      expect(lastLine()).toBe("The check fails on 1 error, set in kzkt.config.yaml.");

      writeConfig("rules:\n  test.store: error\n  test.cache: error\n");

      expect(check(rules)).toBe(FOUND);
      expect(lastLine()).toBe("The check fails on 2 errors, set in kzkt.config.yaml.");
    });

    it("is about failOn where the level of one error only comes from the config file", () => {
      writeConfig(toConfigText("rules: error"));

      expect(check([storeRule("warn"), cacheRule("error")])).toBe(FOUND);

      expect(asProse(lastLine())).toBe(
        "The check fails on 2 errors: failOn is error (the default). Set it in kzkt.config.yaml.",
      );
    });

    it("is about failOn where the config file states what the rule already is", () => {
      writeConfig(toConfigText("rules: error"));

      expect(check([storeRule("error")])).toBe(FOUND);

      expect(asProse(lastLine())).toBe(
        "The check fails on 1 error: failOn is error (the default). Set it in kzkt.config.yaml.",
      );
    });

    it("says that an error is a note in the config file", () => {
      writeConfig(toConfigText("rules: note"));

      expect(check([storeRule("error")])).toBe(OK);

      expect(lastLine()).toBe("The check passes: 1 error is a note in kzkt.config.yaml.");
    });

    it("is about failOn at `never`, and not about the level", () => {
      writeConfig(`failOn: never\n${toConfigText("rules: error")}`);

      expect(check([storeRule("warn")])).toBe(OK);

      expect(lastLine()).toBe("The check passes: failOn is never.");
    });
  });

  it("reads an old id in `rules` as the rule of today, and says the new name", () => {
    const [[oldId, newId] = ["", ""]] = Object.entries(RENAMED_RULE_IDS);
    writeConfig(toConfigText("rules: note", oldId));

    expect(check([storeRule("error", { id: newId })])).toBe(OK);

    expect(written()).toContain(`(${newId}) (note in kzkt.config.yaml)`);
    expect(errors.join("")).toContain(`kzkt: kzkt.config.yaml: \`${oldId}\``);
    expect(errors.join("")).toContain(newId);
  });
});

describe("a raised rule that the config file holds at `warn`", () => {
  const rule = storeRule("error", { raisedIn: { version: "0.5.0", from: "warn" } });

  it.each(["0.5.0", "0.6.0", "1.0.0"])("is a warning in kzkt %s", (engine) => {
    const outcome = checkDesign(
      { design: { designPath: "kzkt/checkout.design.yaml" }, designText: CHECKOUT },
      { components: COMPONENT_REGISTRY, rules: [rule], version: engine },
    );
    const report = toReport(
      [outcome],
      () => undefined,
      { engine, registry: REGISTRY_VERSION, rules: RULES_VERSION },
      { levels: new Map([["test.store", "warn"]]), ignoredRules: new Set() },
    );

    expect(report.annotations.map(getCountedSeverity)).toEqual(["warn"]);
    expect(report.annotations.map((each) => each.stricter)).toEqual([undefined]);
  });
});
