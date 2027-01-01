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
 * answer alone gets one of the three wrong. Phase 40 issue 4.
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
    /kzkt\/checkout\.design\.yaml:\d+ — `timeout` has no effect\. Did you mean `timeoutMs`\?/;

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
    expect(written()).not.toContain("has no effect");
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
    expect(written()).toMatch(/^ {2}p99 +\S+ ?\S* → /m);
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

    expect(written()).toMatch(/^ {2}Receipt mailer +Healthy → Saturated$/m);
  });

  /*
   * The middle state, and the one that did not exist before Phase 44 named a
   * node and Phase 45 named an edge. Reporting `p99 +0.00ms` on a rename is
   * noise dressed as an issue.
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
    expect(written()).toContain("#### kzkt/checkout.design.yaml");
    expect(written()).toContain("| Whole design | Before | After |\n| --- | --- | --- |\n| p99 |");
  });
});

/** A second design beside the checkout one, or a file that does not read. */
const plantAt = (side: "base" | "head", name: string, text = readFileSync(STARTER, "utf8")) => {
  const directory = join(sandbox.root, side, "kzkt");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, `${name}.design.yaml`), text, "utf8");
};

const withSpareNode = (text: string) =>
  text.replace("nodes:\n", "nodes:\n  spare:\n    componentId: cache\n    replicas: 1\n");

describe("a comparison that must not read as quiet", () => {
  const UNREADABLE = "schema: kzkt/design@1\nnodes: 3\n";

  it("tells a new design, a removed one and one that cannot be read apart", () => {
    plant("base");
    plant("head");
    plantAt("base", "old");
    plantAt("head", "new");
    plantAt("base", "broken-now");
    plantAt("head", "broken-now", UNREADABLE);
    plantAt("base", "broken-before", UNREADABLE);
    plantAt("head", "broken-before");

    expect(diff("--format=markdown")).toBe(OK);

    expect(written()).toContain("- kzkt/new.design.yaml — new here");
    expect(written()).toContain("- kzkt/old.design.yaml — removed");
    expect(written()).toContain("- kzkt/broken-now.design.yaml — cannot be compared: ");
    expect(written()).toContain("- kzkt/broken-before.design.yaml — cannot be compared: ");
    expect(written()).toContain("- kzkt/checkout.design.yaml — unchanged");
    expect(written()).not.toContain("checkout.design.yaml — removed");
    expect(written()).not.toContain("Nothing in this pull request");
  });

  it("names a node that was added or removed, where no figure moved", () => {
    plant("base");
    plant("head", withSpareNode);

    diff("--format=human");
    expect(written()).toMatch(/^ {2}Added: .+\.$/m);

    output.length = 0;
    plant("base", withSpareNode);
    plant("head");
    diff("--format=human");
    expect(written()).toMatch(/^ {2}Removed: .+\.$/m);
  });

  it("closes with the sentence of no change only where each design is unchanged", () => {
    plant("base");
    plant("head");
    diff("--format=markdown");
    expect(written()).toContain("Nothing in this pull request changes");

    output.length = 0;
    plant("head", slowerLedger);
    diff("--format=markdown");
    expect(written()).not.toContain("Nothing in this pull request changes");
  });

  it("says that the workload changed too, only where it did", () => {
    const busier = (text: string) => slowerLedger(text).replace("rps: 1200", "rps: 2400");
    plant("base");
    plant("head", slowerLedger);

    diff("--format=markdown");
    expect(written()).not.toContain("workload changed");

    output.length = 0;
    plant("head", busier);
    diff("--format=markdown");
    expect(written()).toContain("The workload changed too");
    expect(written()).toMatch(/\| Served \| [\d.]+k? rps \|/);

    output.length = 0;
    diff("--format=human");
    const sentence = written().replaceAll(/\n */g, " ");
    expect(sentence).toContain("The workload changed too");
    expect(sentence).toMatch(/Served +\S+ rps → \S+ rps/);
  });

  it("refuses a base that is a file, and a format that it does not have", () => {
    plant("base");
    plant("head");
    const errors: string[] = [];
    const writeError = (text: string) => {
      errors.push(text);
    };
    const baseFile = join("..", "base", "kzkt", "checkout.design.yaml");

    expect(run(["diff", baseFile], write, { writeError })).toBe(TOOL_ERROR);
    expect(run(["diff", join("..", "base"), "--format=xml"], write, { writeError })).toBe(
      TOOL_ERROR,
    );
    expect(errors.join("")).toContain("is not a directory");
    expect(errors.join("")).toContain("--format does not take `xml`.");
  });
});

/** The cells of the row of a table that starts with a label, or nothing where it has no such row. */
const readRow = (label: string): string[] | undefined =>
  written()
    .split("\n")
    .map((line) => line.split("|").map((cell) => cell.trim()))
    .find((cells) => cells[1] === label)
    ?.slice(2, 4);

const withSpareCaches = (replicas: number) => (text: string) =>
  text.replace(
    "nodes:\n",
    `nodes:\n  spare:\n    componentId: cache\n    replicas: ${String(replicas)}\n  extra:\n    componentId: cache\n    replicas: 1\n`,
  );

describe("the table of a comment", () => {
  const SHARE = /^\d+(\.\d)?%$/;

  it("gives each figure before and after, and makes the worse one bold", () => {
    plant("base");
    plant("head", slowerLedger);

    diff("--format=markdown");

    const [before, after] = readRow("Errors") ?? [];
    expect(before).toMatch(SHARE);
    expect(after).toMatch(/^\*\*\d+(\.\d)?%\*\*$/);
    expect(readRow("Served")?.[1]).toMatch(/^\*\*.+ rps\*\*$/);
    expect(readRow("Order ledger")).toEqual(["Healthy", expect.stringMatching(/^\*\*.+\*\*$/)]);
    expect(written()).not.toContain("ledger errors");
  });

  it("makes nothing bold that got better", () => {
    plant("base", slowerLedger);
    plant("head");

    diff("--format=markdown");

    expect(readRow("Errors")?.[1]).toMatch(SHARE);
    expect(readRow("Order ledger")?.[1]).toBe("Healthy");
    expect(written()).not.toContain("**");
  });

  it("shows a cost where nothing else moves, in the comment and in the terminal", () => {
    plant("base", withSpareCaches(1));
    plant("head", withSpareCaches(4));

    diff("--format=markdown");

    expect(readRow("Cost")).toEqual([
      expect.stringMatching(/ units$/),
      expect.stringMatching(/^[\d.]+ units$/),
    ]);
    expect(readRow("p99")).toBeUndefined();
    expect(written()).not.toContain("**");

    output.length = 0;
    diff("--format=human");
    expect(written()).toContain("  Cost ");
    expect(written()).not.toContain("moves nothing");
  });

  it("names each node that was added or removed, and tells two of one name apart", () => {
    plant("base");
    plant("head", withSpareCaches(1));
    diff("--format=markdown");
    expect(written()).toContain("\n\nAdded: Cache (spare), Cache (extra).");

    output.length = 0;
    plant("base", withSpareCaches(1));
    plant("head");
    diff("--format=markdown");
    expect(written()).toContain("\n\nRemoved: Cache (spare), Cache (extra).");
  });

  it("keeps the name of a node as text", () => {
    const rename = (text: string) =>
      text.replace("label: Order ledger", 'label: "Led|ger [a](b) *v2*"');
    plant("base", rename);
    plant("head", (text) => rename(slowerLedger(text)));

    diff("--format=markdown");

    expect(written()).toContain("| Led&#124;ger \\[a\\](b) \\*v2\\* | Healthy |");
  });

  it("says in one line that no figure that it prints moves", () => {
    plant("base");
    plant("head", (text) =>
      text.replace("rps: 1200", "rps: 1200.000001").replace("label: Shoppers", "label: Buyers"),
    );

    diff("--format=markdown");

    expect(written()).toContain(
      "- kzkt/checkout.design.yaml — changed, and no figure of the whole design moves, nor any status",
    );
  });

  it("gives no figure for a design that the solver does not settle", () => {
    const loop = join(import.meta.dirname, "..", "fixtures", "cli", "unsettled-loop.design.yaml");
    plant("base", (text) => text.replaceAll("fanout: 2", "fanout: 0.5"), loop);
    plant("head", undefined, loop);

    diff("--format=markdown");

    expect(written()).toContain("The solver does not settle after the change");
    expect(written()).not.toContain("| Whole design |");
  });
});

describe("a change of the workload with no change to the design", () => {
  const busier = (text: string) => text.replace("rps: 1200", "rps: 2400");
  const moreWrites = (text: string) =>
    text.replace("share: 0.65", "share: 0.4").replace("share: 0.35", "share: 0.6");
  const ordersAsReads = (text: string) => text.replace("kind: write", "kind: read");
  const otherEntry = (text: string) =>
    text.replace(
      "label: Orders\n      entryNodeId: client",
      "label: Orders\n      entryNodeId: ledger",
    );
  const otherLabel = (text: string) =>
    text.replace("label: Orders\n      entryNodeId", "label: Buy\n      entryNodeId");
  const withPeak = (rps: number) => (text: string) =>
    text.replace(
      "  requestClasses:\n",
      `  profiles:\n    peak:\n      label: Peak\n      rps: ${String(rps)}\n  requestClasses:\n`,
    );
  const compare = (edit: (text: string) => string, format: "human" | "markdown") => {
    plant("base");
    plant("head", (text) => {
      const edited = edit(text);
      expect(edited).not.toBe(text);
      return edited;
    });
    output.length = 0;
    diff(`--format=${format}`);
    return written().replaceAll(/\n +/g, " ");
  };

  it.each([
    ["the rate", busier],
    ["the shares of the request classes", moreWrites],
    ["a request class from write to read", ordersAsReads],
    ["the node where a request class enters", otherEntry],
  ])("is not unchanged: %s", (_what, edit) => {
    const sentence = compare(edit, "human");
    expect(sentence).not.toContain("unchanged");
    // In brackets on a line with no rows, and a sentence of its own under rows.
    expect(sentence).toContain("workload changed, and the design did not");

    const comment = compare(edit, "markdown");
    expect(comment).toContain("workload changed, and the design did not");
    expect(comment).not.toContain("Nothing in this pull request");
  });

  it("gives the figures before and after a change of the rate", () => {
    expect(compare(busier, "markdown")).toMatch(/\| Served \| [\d.]+k? rps \|/);
  });

  it("says that a new label of a request class moves nothing", () => {
    expect(compare(otherLabel, "human")).toContain(
      "changed, and it moves nothing a solver can see",
    );
  });

  it("says that only the profiles changed, and that it does not compare them", () => {
    expect(compare(withPeak(5000), "human")).toContain(
      "only its workload profiles changed, and diff does not compare them",
    );
    expect(compare(withPeak(5000), "markdown")).not.toContain("Nothing in this pull request");
  });

  it("names the profiles beside a change that it compares", () => {
    const sentence = compare((text) => withPeak(5000)(busier(text)), "human");
    expect(sentence).toContain("The workload changed, and the design did not.");
    expect(sentence).toContain("The workload profiles changed, and diff does not compare them.");
  });

  it("stays unchanged where only a card moved", () => {
    expect(compare((text) => text.replace("x: -672", "x: -900"), "human")).toContain("unchanged");
  });

  it("stays unchanged where only the config file is new", () => {
    plant("base");
    plant("head");
    writeFileSync(join(sandbox.root, "head", "kzkt.config.yaml"), "failOn: warn\n", "utf8");

    diff("--format=human");

    expect(written()).toContain("unchanged");
  });
});

describe("the cost in the terminal", () => {
  const TEMPLATE = join(import.meta.dirname, "..", "..", "designs-template", "shop.design.yaml");
  const oneShopServer = (text: string) =>
    text.replace("label: Shop API\n    replicas: 3", "label: Shop API\n    replicas: 1");
  const sentence = () => written().replaceAll(/\n */g, " ");

  it("is said where it is all that changes", () => {
    plant("base", undefined, TEMPLATE);
    plant("head", oneShopServer, TEMPLATE);

    expect(diff("--format=human")).toBe(OK);
    expect(written()).toMatch(
      /^kzkt\/checkout\.design\.yaml\n {2}Cost +[\d.]+ units → [\d.]+ units\n$/,
    );
  });

  it("stands with the figures, above the nodes, where other figures move too", () => {
    plant("base", undefined, TEMPLATE);
    plant("head", (text) => oneShopServer(text).replace("rps: 400", "rps: 9000"), TEMPLATE);

    diff("--format=human");

    const lines = written().split("\n");
    const findLine = (start: string) => lines.findIndex((line) => line.startsWith(`  ${start} `));
    expect(findLine("Served")).toBeGreaterThan(0);
    expect(findLine("Cost")).toBe(findLine("Served") + 1);
    expect(findLine("Shop API")).toBeGreaterThan(findLine("Cost"));
  });

  it("says that nothing moves only where the cost does not move either", () => {
    plant("base", undefined, TEMPLATE);
    plant("head", (text) => text.replace("title: A small shop", "title: A shop"), TEMPLATE);

    diff("--format=human");

    expect(sentence()).toContain("changed, and it moves nothing a solver can see");
    expect(sentence()).not.toContain("Cost");
  });
});

describe("the rows of a design in the terminal", () => {
  /** A line with its columns closed up to one space. */
  const listLines = () =>
    written()
      .split("\n")
      .map((line) => line.replaceAll(/ +/g, " ").trim());

  it("shows each row of the comment, with no pipes", () => {
    plant("base");
    plant("head", slowerLedger);
    diff("--format=markdown");
    const rows = written()
      .split("\n")
      .filter((line) => /^\| (?!Whole design|---)/.test(line))
      .map((line) => line.replaceAll("**", "").split("|").slice(1, -1));

    output.length = 0;
    diff("--format=human");

    expect(rows.length).toBeGreaterThan(3);
    rows.forEach(([label = "", before = "", after = ""]) => {
      expect(listLines()).toContain(`${label.trim()} ${before.trim()} → ${after.trim()}`);
    });
    expect(written()).not.toContain("|");
  });

  it("sets a design with rows apart, and keeps the one-line ones together", () => {
    (["base", "head"] as const).forEach((side) => {
      plantAt(side, "a");
      plantAt(side, "b");
    });
    plantAt("base", "c");
    plantAt("head", "c", slowerLedger(readFileSync(STARTER, "utf8")));

    diff("--format=human");

    expect(written()).toMatch(
      /^kzkt\/a\.design\.yaml — unchanged\nkzkt\/b\.design\.yaml — unchanged\n\nkzkt\/c\.design\.yaml\n {2}p99 /,
    );
  });
});
