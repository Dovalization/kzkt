import { run } from "kzkt/cli/main";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FOUND = 1;
const OK = 0;

const TEMPLATE = readFileSync("designs-template/shop.design.yaml", "utf8");
/** Each call of the template with no timeout: one issue on four calls, a warning. */
const NO_TIMEOUTS = TEMPLATE.replaceAll(/^ {4}timeoutMs: \d+\n/gm, "");

const ignoring = (text: string, entries: string) =>
  text.replace("title: A small shop\n", `title: A small shop\nignore:\n${entries}`);
const WHOLE = "  - call.without-timeout\n";
const ONE_CALL = "  - rule: call.without-timeout\n    at: api-catalogue\n";

const sandbox = { root: "", cwd: "" };
const output: string[] = [];
const errors: string[] = [];
const kzkt = (...argv: string[]) => {
  output.length = 0;
  return run(argv, (text) => output.push(text), { writeError: (text) => errors.push(text) });
};
const written = () => output.join("").replaceAll(/\n +/g, " ");

const plant = (side: "base" | "head", text: string) => {
  const directory = join(sandbox.root, side);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "shop.design.yaml"), text, "utf8");
};

beforeEach(() => {
  sandbox.root = mkdtempSync(join(tmpdir(), "kzkt-ignore-"));
  sandbox.cwd = process.cwd();
  mkdirSync(join(sandbox.root, "head"), { recursive: true });
  process.chdir(join(sandbox.root, "head"));
  errors.length = 0;
});

afterEach(() => {
  process.chdir(sandbox.cwd);
  rmSync(sandbox.root, { recursive: true, force: true });
});

describe("kzkt check with a list in the design", () => {
  const failOnWarn = ["check", "--fail-on=warn", "--format=human"];

  it("does not fail for a rule of the whole design, and leaves a trace", () => {
    plant("head", NO_TIMEOUTS);
    expect(kzkt(...failOnWarn)).toBe(FOUND);

    plant("head", ignoring(NO_TIMEOUTS, WHOLE));
    expect(kzkt(...failOnWarn)).toBe(OK);
    expect(written()).toContain("(call.without-timeout) (ignored in the design)");
    expect(written()).toContain("Nothing to report.");
    expect(written()).toContain("4 places ignored in the designs.");
  });

  it("still fails for the places that the list does not name", () => {
    plant("head", ignoring(NO_TIMEOUTS, ONE_CALL));

    expect(kzkt(...failOnWarn)).toBe(FOUND);
    expect(written()).toContain("1 issue");
    expect(written()).toContain("1 place ignored in the designs.");
  });

  it("says that a place is suppressed in SARIF, and a notice on GitHub", () => {
    plant("head", ignoring(NO_TIMEOUTS, ONE_CALL));

    kzkt("check", "--format=sarif");
    const { results } = (JSON.parse(output.join("")) as { runs: [{ results: unknown[] }] }).runs[0];
    expect(results.filter((result) => "suppressions" in (result as object))).toHaveLength(1);

    kzkt("check", "--format=github");
    expect(output.join("")).toMatch(
      /::notice [^\n]*%28ignored in the design%29|::notice [^\n]*\(ignored in the design\)/,
    );
  });

  it("checks the rest of a file whose list it cannot take whole", () => {
    plant("head", ignoring(NO_TIMEOUTS, "  - retry.stormy\n  - solve.oscillates\n"));

    expect(kzkt(...failOnWarn)).toBe(FOUND);
    expect(written()).toContain("which no rule declares");
    expect(written()).toContain("cannot be switched off");
    expect(errors).toEqual([]);
  });
});

describe("kzkt diff with a list in the design", () => {
  it("says what the change switches off, and on again", () => {
    plant("base", NO_TIMEOUTS);
    plant("head", ignoring(NO_TIMEOUTS, ONE_CALL));

    expect(kzkt("diff", join("..", "base"), "--format=human")).toBe(OK);
    expect(written()).toContain("Ignored: Call with no timeout, at Shop API → Catalogue cache");
    kzkt("diff", join("..", "base"), "--format=markdown");
    expect(written()).toContain("Ignored: Call with no timeout");
    expect(written()).not.toContain("Nothing in this pull request");

    plant("base", ignoring(NO_TIMEOUTS, WHOLE));
    plant("head", NO_TIMEOUTS);
    kzkt("diff", join("..", "base"), "--format=human");
    expect(written()).toContain("No longer ignored: Call with no timeout");
  });
});
