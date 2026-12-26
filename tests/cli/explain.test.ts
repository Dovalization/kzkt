import { run } from "kzkt/cli/main";
import { SEVERITY_WORD } from "kzkt/cli/terminal";
import { RULES } from "kzkt/registry/loader";
import { SOLVE_FINDING_CATALOGUE } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

/**
 * `kzkt explain` gives the person who met a finding's id on a pull request the
 * two texts the board shows when they ask why. Every id a finding can carry
 * has to explain, or the command fails the one person it exists for.
 */

const OK = 0;
const TOOL_ERROR = 2;

const explain = (...argv: string[]) => {
  const written: string[] = [];
  const errors: string[] = [];
  const exitCode = run(
    ["explain", ...argv],
    (text) => {
      written.push(text);
    },
    {
      writeError: (text) => {
        errors.push(text);
      },
    },
  );
  return { exitCode, output: written.join(""), errorOutput: errors.join("") };
};

/** The first words of a paragraph, which no line break of ours can split. */
const opening = (text: string): string =>
  text.split("\n")[0]?.split(" ").slice(0, 4).join(" ") ?? "";

describe("kzkt explain", () => {
  RULES.forEach((rule) => {
    it(`explains the rule ${rule.id}`, () => {
      const { exitCode, output } = explain(rule.id);

      expect(exitCode).toBe(OK);
      expect(output).toContain(
        `${rule.id}\n${rule.title} (${SEVERITY_WORD[rule.severity]}, a rule)`,
      );
      expect(output).toContain(`What it means\n${opening(rule.meaning)}`);
      expect(output).toContain(`How to fix it\n${opening(rule.howToFix)}`);
    });
  });

  SOLVE_FINDING_CATALOGUE.forEach((finding) => {
    it(`explains the solver's ${finding.ruleId}`, () => {
      const { exitCode, output } = explain(finding.ruleId);

      expect(exitCode).toBe(OK);
      expect(output).toContain(
        `${finding.ruleId}\n${finding.title} (${SEVERITY_WORD[finding.severity]}, from the solver)`,
      );
      expect(output).toContain(`What it means\n${opening(finding.meaning)}`);
      expect(output).toContain(`How to fix it\n${opening(finding.howToFix)}`);
    });
  });

  it("lists every id when it is given none", () => {
    const { exitCode, output } = explain();

    expect(exitCode).toBe(OK);
    [
      ...RULES.map((rule) => rule.id),
      ...SOLVE_FINDING_CATALOGUE.map((each) => each.ruleId),
    ].forEach((id) => {
      expect(output).toContain(`  ${id} `);
    });
  });

  it("lists each section in the order of its ids, and only solver ids under the solver", () => {
    const { output } = explain();
    const [rules = "", solver = ""] = output.split("From the solver");
    const idsIn = (section: string) =>
      section
        .split("\n")
        .filter((line) => /^ {2}\S/.test(line))
        .map((line) => line.trim().split(" ")[0] ?? "");

    [idsIn(rules), idsIn(solver)].forEach((ids) => {
      expect(ids).toEqual([...ids].sort((one, other) => one.localeCompare(other)));
    });
    expect(idsIn(rules).filter((id) => id.startsWith("solve."))).toEqual([]);
    expect(idsIn(solver).every((id) => id.startsWith("solve."))).toBe(true);
  });

  it("names a fix and the rule that silences it, where the rule has them", () => {
    const { output } = explain("retry.without-timeout");

    expect(output).toContain("The board offers a fix: it sets `timeoutMs`");
    expect(output).toMatch(/that retry\.storm\s+is about/);
  });

  it("says which field the app takes you to, where only you know the figure", () => {
    const { output } = explain("network.cross-zone-sync-call");

    expect(output).toContain("The app takes you to this field: `networkMs`, on the edge.");
    expect(output).not.toContain("The board offers a fix");
  });

  it("keeps each line inside 80 columns, for every id", () => {
    [
      ...RULES.map((rule) => rule.id),
      ...SOLVE_FINDING_CATALOGUE.map((each) => each.ruleId),
    ].forEach((id) => {
      const { output } = explain(id);
      expect(Math.max(...output.split("\n").map((line) => line.length))).toBeLessThanOrEqual(80);
    });
  });

  it("explains an old id as the rule that has the new id, and says on stderr that it changed", () => {
    const errors: string[] = [];
    const written: string[] = [];
    const exitCode = run(
      ["explain", "datastore.hot-partition"],
      (text) => {
        written.push(text);
      },
      {
        writeError: (text) => {
          errors.push(text);
        },
      },
    );

    expect(exitCode).toBe(OK);
    expect(errors).toEqual(["kzkt: `datastore.hot-partition` is now `datastore.hot-shard`.\n"]);
    expect(written.join("")).toBe(explain("datastore.hot-shard").output);
    expect(written.join("")).not.toContain("is now");
  });

  it("refuses an id that nothing declares, and says where the list is", () => {
    const { exitCode, errorOutput } = explain("retry.without-timeot");

    expect(exitCode).toBe(TOOL_ERROR);
    expect(errorOutput).toContain("`kzkt explain` lists them");
  });
});
