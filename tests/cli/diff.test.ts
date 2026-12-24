import { run } from "kzkt/cli/main";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * `kzkt diff <base>`, end to end, against two real directories.
 *
 * **Three outcomes, not two**, which is the whole reason this command carries
 * two comparisons rather than deriving one from the other. `layout` and
 * `routes` sit outside the canonical form, `label` sits inside it and outside
 * the solver, and everything else moves both — so a report built on either
 * answer alone gets one of the three wrong. Phase 40 finding 4.
 *
 * `process.chdir` for the same reason `main.test.ts` does it: this is invoked
 * from a working directory in every CI step that will ever run it.
 */

const GOLDEN = join(import.meta.dirname, "..", "format", "golden");
const OK = 0;
const TOOL_ERROR = 2;

const sandbox = { root: "", cwd: "" };
const output: string[] = [];
const write = (text: string) => {
  output.push(text);
};
const written = () => output.join("");

const STARTER = join(GOLDEN, "checkout.fan-out.design.yaml");
const REPOSITORY_DESIGN = join(import.meta.dirname, "..", "..", "kzkt", "checkout.design.yaml");

/** The same design in both trees, each side optionally edited. */
const plant = (side: "base" | "head", mutate?: (text: string) => string, from = STARTER) => {
  const directory = join(sandbox.root, side, "kzkt");
  mkdirSync(directory, { recursive: true });
  const text = readFileSync(from, "utf8");
  writeFileSync(join(directory, "checkout.design.yaml"), mutate ? mutate(text) : text, "utf8");
};

beforeEach(() => {
  sandbox.root = mkdtempSync(join(tmpdir(), "kzkt-diff-"));
  sandbox.cwd = process.cwd();
  mkdirSync(join(sandbox.root, "head"), { recursive: true });
  process.chdir(join(sandbox.root, "head"));
  output.length = 0;
});

afterEach(() => {
  process.chdir(sandbox.cwd);
  rmSync(sandbox.root, { recursive: true, force: true });
});

const diff = (...argv: string[]) => run(["diff", join("..", "base"), ...argv], write);

/*
 * A capacity change that moves a figure. `orders` autoscales, so a change to its
 * replicas moves nothing at this load; the ledger has a fixed fleet.
 */
const slowerLedger = (text: string) =>
  text.replace(
    "label: Order ledger\n    replicas: 2",
    "label: Order ledger\n    params:\n      replicaCapacityRps: 800\n    replicas: 2",
  );

describe("a key that nothing reads, in a file that the change touched", () => {
  const withSlip = (text: string) =>
    text.replace("    mode: sync\n", "    mode: sync\n    timeout: 200\n");
  const SENTENCE =
    /kzkt\/checkout\.design\.yaml:\d+ — Nothing reads `timeout` here\. Did you mean `timeoutMs`\?/;

  it("is named under the comparison, which cannot see it", () => {
    plant("base");
    plant("head", withSlip);

    expect(diff("--format", "markdown")).toBe(OK);
    expect(written()).toContain("unchanged");
    expect(written()).toMatch(new RegExp(`### In the files\\n\\n- ${SENTENCE.source}`));

    output.length = 0;
    expect(diff("--format", "human")).toBe(OK);
    expect(written().replaceAll(/\n */g, " ")).toMatch(SENTENCE);
  });

  it("is not named where the change did not touch the file", () => {
    plant("base", withSlip);
    plant("head", withSlip);

    expect(diff("--format", "markdown")).toBe(OK);
    expect(written()).not.toContain("Nothing reads");
  });
});

describe("kzkt diff", () => {
  it("reads a folder that the base does not have as a folder with no design", () => {
    mkdirSync(join(sandbox.root, "base"));
    plant("head");

    expect(diff("kzkt", "--format=human")).toBe(OK);
    expect(written()).toBe("Nothing to compare against — the base has no designs.\n");
  });

  it("says that each design of a folder that the head does not have is removed", () => {
    plant("base");

    expect(diff("kzkt", "--format=human")).toBe(OK);
    expect(written()).toContain("kzkt/checkout.design.yaml — removed");
  });

  // A typed path that is wrong would else read as two empty trees, and pass.
  it("refuses a path that neither tree has", () => {
    plant("base");
    plant("head");
    const errors: string[] = [];
    const writeError = (text: string) => {
      errors.push(text);
    };

    expect(run(["diff", join("..", "base"), "kzkd"], write, { writeError })).toBe(TOOL_ERROR);
    expect(errors.join("")).toBe("kzkt: neither tree has `kzkd`\n");
  });

  it("never fails a build, because it has no verdict to reach", () => {
    plant("base");
    plant("head", slowerLedger);

    // `check` is the command with an exit code that means something. This one
    // exists to be readable on a pull request that already passed.
    expect(diff("--format=human")).toBe(OK);
  });

  it("reports what a capacity change did to the numbers", () => {
    plant("base");
    plant("head", slowerLedger);

    diff("--format=human");

    expect(written()).toContain("kzkt/checkout.design.yaml");
    expect(written()).toMatch(/p99 [+-]\d/);
  });

  /*
   * The mailer reads the queue, off the path a request waits on, so this moves
   * one node and no system figure. The line once ended at its dash.
   */
  it("names a node whose status moved when no system figure did", () => {
    const mailerAtOne = (text: string) =>
      text.replace(
        "label: Receipt mailer\n    replicas: 3",
        "label: Receipt mailer\n    replicas: 1",
      );
    plant("base", undefined, REPOSITORY_DESIGN);
    plant("head", mailerAtOne, REPOSITORY_DESIGN);

    diff("--format=human");

    expect(written()).toContain("kzkt/checkout.design.yaml — mailer healthy → saturated");
  });

  /*
   * The middle state, and the one that did not exist before Phase 44 named a
   * node and Phase 45 named an edge. Reporting `p99 +0.00ms` on a rename is
   * noise dressed as a finding.
   */
  it("says a rename changed the design and moved nothing", () => {
    plant("base");
    plant("head", (text) =>
      text.replace("  client-edge:\n", "  client-edge:\n    label: place an order\n"),
    );

    diff("--format=human");

    expect(written()).toContain("moves nothing a solver can see");
    expect(written()).not.toMatch(/p99/);
  });

  /*
   * And the top state. `routes` is outside the canonical form by invariant 11,
   * so fixing an edge must not change what a design compares as — a file the
   * reviewer can see differ, reported as the same design.
   *
   * Re-fixes the route the starter ships with rather than appending one: the
   * checkout starter has carried `routes` since Phase 51, and a second block
   * under the same key is a YAML error, not a design.
   */
  it("treats a re-fixed edge as no change at all", () => {
    plant("base");
    plant("head", (text) => {
      expect(text).toContain("side: bottom");
      return text.replace("side: bottom", "side: left");
    });

    diff("--format=human");

    expect(written()).toContain("unchanged");
  });

  it("says so rather than reporting nothing when the base has no designs", () => {
    mkdirSync(join(sandbox.root, "base"), { recursive: true });
    plant("head");

    diff("--format=human");

    expect(written()).toContain("Nothing to compare against");
  });

  it("refuses a base that is not a directory", () => {
    plant("base");
    plant("head");

    const errors: string[] = [];
    const writeError = (text: string) => {
      errors.push(text);
    };

    expect(run(["diff"], write, { writeError })).toBe(TOOL_ERROR);
    expect(errors.join("")).toContain("base directory");
  });

  it("renders a comment body under GITHUB_ACTIONS", () => {
    plant("base");
    plant("head", slowerLedger);

    diff("--format=markdown");

    expect(written()).toContain("### What this changes");
    expect(written()).toContain("- kzkt/checkout.design.yaml");
  });
});
