import { FILE_ISSUES } from "kzkt/cli/file-issues";
import { run } from "kzkt/cli/main";
import { SEVERITY_WORD } from "kzkt/cli/terminal";
import { RULES } from "kzkt/registry/loader";
import { SOLVE_ISSUE_CATALOGUE } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

/**
 * `kzkt explain` gives the person who met an issue's id on a pull request the
 * two texts the board shows when they ask why. Every id an issue can carry
 * has to explain, or the command fails the one person it exists for.
 */

const ISSUES = [...SOLVE_ISSUE_CATALOGUE, ...FILE_ISSUES];
const ALL_IDS = [...RULES.map((rule) => rule.id), ...ISSUES.map((each) => each.ruleId)];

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
      expect(output).toContain(`${rule.id}\n${rule.title} (${SEVERITY_WORD[rule.severity]})`);
      expect(output).toContain(`What it means\n${opening(rule.meaning)}`);
      expect(output).toContain(`How to fix it\n${opening(rule.howToFix)}`);
    });
  });

  ISSUES.forEach((issue) => {
    it(`explains ${issue.ruleId}, which no rule file declares`, () => {
      const { exitCode, output } = explain(issue.ruleId);

      expect(exitCode).toBe(OK);
      expect(output).toContain(
        `${issue.ruleId}\n${issue.title} (${SEVERITY_WORD[issue.severity]})`,
      );
      expect(output).toContain(`What it means\n${opening(issue.meaning)}`);
      expect(output).toContain(`How to fix it\n${opening(issue.howToFix)}`);
    });
  });

  it("lists every id when it is given none", () => {
    const { exitCode, output } = explain();

    expect(exitCode).toBe(OK);
    ALL_IDS.forEach((id) => {
      expect(output).toContain(`  ${id} `);
    });
  });

  it("lists all of them in one list, in the order of their ids", () => {
    const listed = explain()
      .output.split("\n")
      .filter((line) => /^ {2}\S/.test(line))
      .map((line) => line.trim().split(" ")[0] ?? "");

    expect(listed).toEqual([...ALL_IDS].sort((one, other) => one.localeCompare(other)));
  });

  it("names a fix and the rule that silences it, where the rule has them", () => {
    const { output } = explain("retry.without-timeout");

    expect(output).toContain("The board offers a fix: it sets `timeoutMs`");
    expect(output).toMatch(/that retry\.storm\s+is about/);
  });

  it("says which field the app takes you to, where only you know the figure", () => {
    const { output } = explain("network.cross-zone-sync-call");

    expect(output).toContain("The app takes you to this field: `networkMs`, on the call.");
    expect(output).not.toContain("The board offers a fix");
  });

  it("keeps each line inside 80 columns, for every id", () => {
    ALL_IDS.forEach((id) => {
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
    const { exitCode, output, errorOutput } = explain("retry.without-timeot");

    expect(exitCode).toBe(TOOL_ERROR);
    expect(errorOutput).toBe(
      "kzkt: no issue matches `retry.without-timeot`.\nDid you mean `kzkt explain retry.without-timeout`?\nkzkt explain lists the issues.\n",
    );
    expect(output).toBe("");
  });

  it("offers nothing where no id and no title is near", () => {
    expect(explain("kubernetes").errorOutput).toBe(
      "kzkt: no issue matches `kubernetes`.\nkzkt explain lists the issues.\n",
    );
  });

  it("offers the id of a title that was mistyped", () => {
    expect(explain("Node at its limot").errorOutput).toContain(
      "Did you mean `kzkt explain capacity.at-limit`?",
    );
  });

  it("lists the issues that a part of an id or of a title matches, in the order of their ids", () => {
    const { exitCode, output } = explain("retry");
    const listed = [...output.matchAll(/^ {2}(\S+)/gm)].map(([, id]) => id);
    const matching = [...RULES.map(({ id, title }) => ({ ruleId: id, title })), ...ISSUES].filter(
      ({ ruleId, title }) => `${ruleId} ${title}`.toLowerCase().includes("retry"),
    );

    expect(exitCode).toBe(OK);
    expect(listed).toEqual(matching.map(({ ruleId }) => ruleId).sort());
    expect(output).toMatch(new RegExp(`^${matching.length.toString()} issues match "retry":\n`));
    expect(output.endsWith("\nkzkt explain <id> explains one.\n")).toBe(true);
  });

  it.each([
    ["at its limit", "capacity.at-limit"],
    ["Node at its limit", "capacity.at-limit"],
    ["CAPACITY.AT-LIMIT", "capacity.at-limit"],
    ["into-rate", "retry.into-rate-limit"],
  ])("explains the one issue that `%s` names", (words, id) => {
    expect(explain(words)).toEqual(explain(id));
  });

  it("explains the title that is the words in full, though a longer title holds them", () => {
    expect(explain("retry storm")).toEqual(explain("retry.storm"));
  });

  it.each([
    [["retry", "storm"], "retry.storm"],
    [["at", "its", "limit"], "capacity.at-limit"],
  ])("joins the words of %j, as a title without quotation marks", (words, id) => {
    expect(explain(...words)).toEqual(explain(id));
  });

  it("names the joined words where nothing matches them, and offers what is near", () => {
    expect(explain("at", "its", "limits").errorOutput).toBe(
      "kzkt: no issue matches `at its limits`.\nDid you mean `kzkt explain capacity.at-limit`?\nkzkt explain lists the issues.\n",
    );
  });

  it("lists every issue for empty words, as for none", () => {
    expect(explain("")).toEqual(explain());
  });
});
