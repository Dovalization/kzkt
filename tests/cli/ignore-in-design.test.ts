import { run } from "kzkt/cli/main";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FOUND = 1;
const OK = 0;

const TEMPLATE = readFileSync("designs-template/shop.design.yaml", "utf8");
/**
 * Each call between services with no timeout and two attempts: one issue on four calls, a warning.
 * Its rule is not a new one, so that it blocks in this version as in the next.
 */
const NO_TIMEOUTS = TEMPLATE.replaceAll(
  /^ {4}timeoutMs: \d+\n/gm,
  "    retry:\n      attempts: 2\n",
);

const ignoring = (text: string, entries: string) =>
  text.replace("title: A small shop\n", `title: A small shop\nignore:\n${entries}`);
const WHOLE = "  - retry.without-timeout\n";
const ONE_CALL = "  - rule: retry.without-timeout\n    at: api-catalogue\n";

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
    expect(written()).toContain("(retry.without-timeout) (ignored in the design)");
    expect(written()).toContain("The check passes: 1 warning is ignored in the design.");
    expect(written()).toContain("4 places ignored in the designs.");
  });

  it("still fails for the places that the list does not name", () => {
    plant("head", ignoring(NO_TIMEOUTS, ONE_CALL));

    expect(kzkt(...failOnWarn)).toBe(FOUND);
    expect(written()).toContain("The check fails on 1 warning: failOn is warn (--fail-on).");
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
    expect(written()).toContain("Ignored: Retries with no timeout, at Shop API → Catalogue cache");
    kzkt("diff", join("..", "base"), "--format=markdown");
    expect(written()).toContain("Ignored: Retries with no timeout");
    expect(written()).not.toContain("Nothing in this pull request");

    plant("base", ignoring(NO_TIMEOUTS, WHOLE));
    plant("head", NO_TIMEOUTS);
    kzkt("diff", join("..", "base"), "--format=human");
    expect(written()).toContain("No longer ignored: Retries with no timeout");
  });
});

const FLOW_EDGES = `edges: {api-catalogue: {from: {nodeId: api}, to: {nodeId: catalogue}, mode: sync, fanout: 1, retry: {attempts: 2}}, api-orders: {from: {nodeId: api}, to: {nodeId: orders}, mode: sync, fanout: 1, retry: {attempts: 2}}, catalogue-orders: {from: {nodeId: catalogue}, to: {nodeId: orders}, mode: sync, fanout: 1, retry: {attempts: 2}}, client-edge: {from: {nodeId: client}, to: {nodeId: edge}, mode: sync, fanout: 1}, edge-api: {from: {nodeId: edge}, to: {nodeId: api}, mode: sync, fanout: 1, retry: {attempts: 2}}}
`;

describe("kzkt with a list that a person wrote by hand", () => {
  it("switches nothing off for an entry with a misspelled key, and names its line", () => {
    plant(
      "head",
      ignoring(NO_TIMEOUTS, "  - rule: retry.without-timeout\n    att: api-catalogue\n"),
    );

    expect(kzkt("check", "--fail-on=warn", "--format=github")).toBe(FOUND);
    expect(output.join("")).toMatch(/line=4,[^\n]*switches nothing off/);
  });

  it("writes an ignored result as a note in SARIF", () => {
    plant("head", ignoring(NO_TIMEOUTS, WHOLE));

    kzkt("check", "--format=sarif");
    const { results } = (
      JSON.parse(output.join("")) as { runs: [{ results: { level: string }[] }] }
    ).runs[0];
    const ignored = results.filter((result) => "suppressions" in result);

    expect(ignored).toHaveLength(4);
    expect(new Set(ignored.map(({ level }) => level))).toEqual(new Set(["note"]));
  });

  it("names the line of an entry in its note", () => {
    plant("head", ignoring(NO_TIMEOUTS, `${WHOLE}  - retry.stormy\n`));

    kzkt("check", "--format=github");
    expect(output.join("")).toMatch(/line=5,[^\n]*which no rule declares/);
  });

  it("switches a note about the file off, also from the design", () => {
    const misspelled = NO_TIMEOUTS.replace("    replicas: 3\n", "$&    replica: 3\n");
    plant("head", ignoring(misspelled, "  - file.unread-key\n"));

    kzkt("check");
    expect(written()).toContain("(file.unread-key) (ignored in the design)");
  });

  it("counts places, also where one line holds several calls", () => {
    const oneLine = NO_TIMEOUTS.replace(/^edges:\n(?: {2}.*\n)+/m, FLOW_EDGES);
    plant("head", ignoring(oneLine, WHOLE));

    kzkt("check", "--format=human");
    expect(written()).toContain("4 places ignored in the designs.");
  });

  it("names the list of a design that the base does not have", () => {
    mkdirSync(join(sandbox.root, "base"), { recursive: true });
    writeFileSync(join(sandbox.root, "base", "other.design.yaml"), TEMPLATE, "utf8");
    plant("head", ignoring(NO_TIMEOUTS, ONE_CALL));

    kzkt("diff", join("..", "base"), "--format=human");
    expect(written()).toContain("Ignored: Retries with no timeout, at Shop API → Catalogue cache");
  });
});

describe("kzkt fmt with an entry that switches nothing off", () => {
  const misspelled = ignoring(
    NO_TIMEOUTS,
    "  - cache.is-the-store\n  - rule: retry.without-timeout\n    att: api-catalogue\n",
  );
  const named = /line 5: an entry of `ignore` with `att`/;

  it("names the entry and its line before it takes it out", () => {
    plant("head", misspelled);

    expect(kzkt("fmt", "--check")).toBe(FOUND);
    expect(output.join("")).toMatch(named);
    expect(output.join("")).toContain("would be removed");

    expect(kzkt("fmt")).toBe(OK);
    expect(output.join("")).toMatch(named);
    expect(output.join("")).toContain("is removed");
    expect(readFileSync("shop.design.yaml", "utf8")).not.toContain("att:");
  });
});
