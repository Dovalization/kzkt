import { run } from "kzkt/cli/main";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * Every command's text for people follows one set of conventions: colour only
 * when the caller says a terminal takes it, colour that never moves a column or
 * a line break, and lines that fit in 80 columns.
 *
 * `--format human` is explicit, because under GitHub Actions `check` and `diff`
 * default to formats for programs, which are never painted.
 */

const ROOT = join(import.meta.dirname, "..", "..");
const STARTER = readFileSync(join(ROOT, "kzkt/checkout.design.yaml"), "utf8");
const RETRIED = readFileSync(
  join(ROOT, "tests/format/golden/checkout.fan-out.design.yaml"),
  "utf8",
);

// eslint-disable-next-line no-control-regex -- the escape code is what is under test
const ESCAPE_CODE = /\u001b\[\d+m/g;

const sandbox = { repo: "", cwd: "" };

const write = (at: string, text: string) => {
  mkdirSync(join(sandbox.repo, at, ".."), { recursive: true });
  writeFileSync(join(sandbox.repo, at), text, "utf8");
};

beforeEach(() => {
  sandbox.repo = mkdtempSync(join(tmpdir(), "kzkt-colour-"));
  sandbox.cwd = process.cwd();
  process.chdir(sandbox.repo);
  write("kzkt/checkout.design.yaml", STARTER);
  write("kzkt/checkout.fan-out.design.yaml", RETRIED);
  // The base has one mailer, so the diff has a status that moves.
  write(
    "base/kzkt/checkout.design.yaml",
    STARTER.replace(
      "label: Receipt mailer\n    replicas: 3",
      "label: Receipt mailer\n    replicas: 1",
    ),
  );
  write("base/kzkt/checkout.fan-out.design.yaml", RETRIED);
});

afterEach(() => {
  process.chdir(sandbox.cwd);
  rmSync(sandbox.repo, { recursive: true, force: true });
});

const outputOf = (argv: readonly string[], isColour: boolean): string => {
  const written: string[] = [];
  run(
    argv,
    (text) => {
      written.push(text);
    },
    { isColour },
  );
  return written.join("");
};

const COMMANDS: readonly (readonly string[])[] = [
  ["check", "--format", "human", "kzkt"],
  ["diff", "--format", "human", "base", "kzkt"],
  ["solve", "kzkt"],
  ["explain"],
  ["explain", "retry.without-timeout"],
];

describe("the text for people", () => {
  COMMANDS.forEach((argv) => {
    const name = argv.join(" ");

    it(`is plain unless a terminal takes colour: kzkt ${name}`, () => {
      const plain = outputOf(argv, false);
      const painted = outputOf(argv, true);

      expect(plain).not.toMatch(ESCAPE_CODE);
      expect(painted).toMatch(ESCAPE_CODE);
      expect(painted.replaceAll(ESCAPE_CODE, "")).toBe(plain);
    });

    it(`fits in 80 columns: kzkt ${name}`, () => {
      const lines = outputOf(argv, false).split("\n");

      expect(lines.filter((line) => [...line].length > 80)).toEqual([]);
    });
  });

  it("gives a status that moved the board's colours", () => {
    const painted = outputOf(["diff", "--format", "human", "base", "kzkt"], true);

    expect(painted).toContain("\u001b[31msaturated\u001b[0m → \u001b[32mhealthy\u001b[0m");
  });

  it("gives a finding's severity its colour", () => {
    const painted = outputOf(["check", "--format", "human", "kzkt"], true);

    expect(painted).toContain("\u001b[31merror\u001b[0m");
  });

  it("never paints a format that a program reads", () => {
    ["sarif", "github"].forEach((format) => {
      expect(outputOf(["check", "--format", format, "kzkt"], true)).not.toMatch(ESCAPE_CODE);
    });
    expect(outputOf(["diff", "--format", "markdown", "base", "kzkt"], true)).not.toMatch(
      ESCAPE_CODE,
    );
  });
});
