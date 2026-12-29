import { FILE_ISSUES } from "kzkt/cli/file-issues";
import { COMMAND_HELP } from "kzkt/cli/help";
import { DECLARED_FLAGS, run } from "kzkt/cli/main";
import { RULES } from "kzkt/registry/loader";
import { SOLVE_ISSUE_CATALOGUE } from "kzkt/simulation/solver";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * The command, end to end, against a real directory.
 *
 * **The exit codes are the interface**, and the one that is easy to get wrong is
 * the third. A colleague's newer file arriving in an older CLI must not read as
 * "your design is broken" — it is the TOOL that cannot do its job, and a
 * pipeline that cannot tell those apart tells its user the wrong thing.
 *
 * `process.chdir` rather than a root argument: the command resolves paths from
 * the working directory the way every CI step invokes it, and a root parameter
 * only tests would ever pass is a seam that proves less than it costs.
 */

const GOLDEN = join(import.meta.dirname, "..", "format", "golden");

const OK = 0;
const FOUND = 1;
const TOOL_ERROR = 2;

/** A const-owned box, because the suite needs a fresh directory per test. */
const sandbox = { repo: "", cwd: "" };

const output: string[] = [];
const write = (text: string) => {
  output.push(text);
};
const written = () => output.join("");

const errorOutput: string[] = [];
const writeError = (text: string) => {
  errorOutput.push(text);
};
const writtenErrors = () => errorOutput.join("");

/** A repository with one design in it, at the path the format expects. */
const plant = (name: string, at: string, mutate?: (text: string) => string) => {
  const directory = join(sandbox.repo, at);
  mkdirSync(directory, { recursive: true });
  const text = readFileSync(join(GOLDEN, `${name}.design.yaml`), "utf8");
  writeFileSync(join(directory, `${name}.design.yaml`), mutate ? mutate(text) : text, "utf8");
};

/** The checkout at sixteen times its traffic, where its retries are a storm and the check blocks. */
const underLoad = (text: string): string => text.replace("  rps: 1200\n", "  rps: 19200\n");

/** One more node, with a call that also carries a request class which the workload does not have. */
const withUndeclaredClass = (text: string): string =>
  text.replace(
    "edges: {}\n",
    "  api:\n    componentId: app-server\n    replicas: 2\nedges:\n  client-api:\n    from:\n      nodeId: client\n    to:\n      nodeId: api\n    mode: sync\n    carries:\n      - edits\n      - joins\n      - ghost\n    fanout: 1\n    timeoutMs: 1000\n",
  );

/** The path `plant` wrote to, which every assertion here names. */
const planted = (name: string, at: string) => join(sandbox.repo, at, `${name}.design.yaml`);

beforeEach(() => {
  sandbox.repo = mkdtempSync(join(tmpdir(), "kzkt-cli-"));
  sandbox.cwd = process.cwd();
  process.chdir(sandbox.repo);
  output.length = 0;
  errorOutput.length = 0;
});

afterEach(() => {
  process.chdir(sandbox.cwd);
  rmSync(sandbox.repo, { recursive: true, force: true });
});

describe("kzkt check", () => {
  it("exits 0 and says so when a design has nothing to report", () => {
    // The scenario that starts from nothing, so this is a lone `client`
    // — a design no rule in the corpus can match. `feed.read-path` was here
    // until it gained a starter, and while that starter is clean at 1x, "clean
    // today" is a fact about the corpus rather than about the case under test.
    plant("collab.live-room", "infra/room/kzkt");

    expect(run(["check", "--format=human"], write)).toBe(OK);
    expect(written()).toContain("1 design read.\nThe check passes: nothing to report.\n");
  });

  it("exits 1 on an issue, naming the file and the rule", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt", underLoad);

    expect(run(["check", "--format=human"], write)).toBe(FOUND);
    expect(written()).toContain("infra/checkout/kzkt/checkout.fan-out.design.yaml");
    expect(written()).toContain("(retry.without-timeout)");
  });

  it("names a key that nothing reads, and fails no build for it", () => {
    plant("collab.live-room", "infra/room/kzkt", (text) =>
      text.replace("    replicas: 1\n", "    replicas: 1\n    replica: 2\n"),
    );

    expect(run(["check", "--format=human", "--fail-on=warn"], write)).toBe(OK);
    expect(written().replaceAll(/\n */g, " ")).toMatch(
      /note {3}A key that has no effect \(file\.unread-key\) infra\/room\/kzkt\/collab\.live-room\.design\.yaml:\d+ `replica` has no effect\. Did you mean `replicas`\?/,
    );

    output.length = 0;
    expect(run(["check", "--format=github"], write)).toBe(OK);
    expect(written()).toMatch(/::notice file=.*,line=\d+,title=A key that has no effect::`/);
  });

  it("names the node that a request class enters at and that is not there", () => {
    plant("collab.live-room", "infra/room/kzkt", (text) =>
      text.replace("entryNodeId: client", "entryNodeId: cleint"),
    );

    run(["check", "--format=human"], write);
    expect(written().replaceAll(/\n */g, " ")).toContain(
      "enters at `cleint`, which is not in the design. Did you mean `client`?",
    );
  });

  it("exits 1 on a file that does not parse, naming the field", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt", (text) =>
      text.replace("replicas: 4", "replicas: four"),
    );

    expect(run(["check", "--format=human"], write)).toBe(FOUND);
    expect(written()).toMatch(/nodes\.orders\.replicas/);
  });

  it("exits 2 on a file from a build newer than this one", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt", (text) =>
      text.replace(/kzkt\/design@\d+/, "kzkt/design@3"),
    );

    // Not 1: the design is not the problem, this build is.
    expect(run(["check", "--format=human"], write)).toBe(TOOL_ERROR);
    expect(written()).toMatch(/Upgrade\s+`kzkt`/);
  });

  it("finds every design in a tree, and only the files that claim to be ours", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt", underLoad);
    plant("feed.read-path", "infra/feed/kzkt");
    // Somebody else's `.design.yaml`, which the schema line is the only way to
    // tell apart — FORMAT §2.
    mkdirSync(join(sandbox.repo, "vendor"), { recursive: true });
    writeFileSync(
      join(sandbox.repo, "vendor", "theirs.design.yaml"),
      "schema: acme/thing@1\nname: theirs\n",
    );

    expect(run(["check", "--format=github"], write)).toBe(FOUND);
    expect(written()).not.toContain("vendor/theirs.design.yaml");
  });

  it("takes a single file as readily as a directory", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt", underLoad);

    expect(
      run(["check", "infra/checkout/kzkt/checkout.fan-out.design.yaml", "--format=human"], write),
    ).toBe(FOUND);
  });

  it("says that it found no design, and exits as a tool error, when there is none", () => {
    expect(run(["check", "--format=human"], write, { writeError })).toBe(TOOL_ERROR);
    expect(writtenErrors()).toMatch(/^kzkt: no design found in /);
  });

  it("writes byte-identical output on two runs of the same commit", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt");

    run(["check", "--format=sarif"], write);
    const first = written();
    output.length = 0;
    run(["check", "--format=sarif"], write);

    expect(written()).toBe(first);
  });
});

describe("kzkt check, configured", () => {
  const configure = (yaml: string) => {
    writeFileSync(join(sandbox.repo, "kzkt.config.yaml"), yaml, "utf8");
  };

  it("still reports an ignored rule, and stops failing on it", () => {
    // The behaviour that makes the gate adoptable: a team turns it on, sees
    // everything, and blocks only on what they agreed to block on.
    plant("checkout.fan-out", "infra/checkout/kzkt");
    configure("ignore:\n  - retry.without-timeout\n");

    expect(run(["check", "--format=human"], write)).toBe(OK);
    expect(written()).toContain("(retry.without-timeout)");
  });

  it("fails on a rule that was new in the version before this one", () => {
    // `Rule.introducedIn`. `queue.no-consumer` was new in 0.2.0, which reported it
    // and did not fail on it. From 0.3.0 it counts, as the record of changes said.
    const unreadQueue = [
      "schema: kzkt/design@1",
      "title: A queue that nothing reads",
      "nodes:",
      "  client:",
      "    componentId: client",
      "    replicas: 1",
      "  api:",
      "    componentId: app-server",
      "    replicas: 2",
      "  queue:",
      "    componentId: queue",
      "    replicas: 2",
      "edges:",
      "  client-api:",
      "    from:",
      "      nodeId: client",
      "    to:",
      "      nodeId: api",
      "    mode: sync",
      "    fanout: 1",
      "  api-queue:",
      "    from:",
      "      nodeId: api",
      "    to:",
      "      nodeId: queue",
      "    mode: async",
      "    fanout: 1",
      "workload:",
      "  rps: 500",
      "  requestClasses:",
      "    reads:",
      "      label: Reads",
      "      entryNodeId: client",
      "      traffic:",
      "        share: 1",
      "",
    ].join("\n");
    const directory = join(sandbox.repo, "infra/queue/kzkt");
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "queue.design.yaml"), unreadQueue, "utf8");

    expect(run(["check", "--fail-on=warn", "--format=human"], write)).toBe(FOUND);
    expect(written()).toContain("(queue.no-consumer)");
    expect(written()).not.toContain("can block from");
  });

  it("is at the version that the package declares", () => {
    const declared = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../packages/kzkt/package.json"), "utf8"),
    ) as { version: string };

    expect(run(["version"], write)).toBe(OK);
    expect(written()).toContain(`kzkt ${declared.version}\n`);
    expect(declared.version).toBe("0.4.0");
  });

  it("refuses an ignored rule id no rule declares", () => {
    // A typo'd suppression that appears to work is how a gate stops gating.
    plant("checkout.fan-out", "infra/checkout/kzkt");
    configure("ignore:\n  - retry.without-timout\n");

    expect(run(["check"], write, { writeError })).toBe(TOOL_ERROR);
    expect(writtenErrors()).toContain("which no rule declares");
  });

  it("fails no build for an issue of the solver that the config switches off", () => {
    plant("collab.live-room", "infra/room/kzkt", withUndeclaredClass);
    expect(run(["check", "--fail-on=warn"], write)).toBe(FOUND);
    expect(written()).toContain("solve.unknown-request-class");

    configure("ignore:\n  - solve.unknown-request-class\n  - file.unread-key\n");

    expect(run(["check", "--fail-on=warn"], write, { writeError })).toBe(OK);
    expect(writtenErrors()).toBe("");
  });

  it("can switch off each id that a report prints, or says why it cannot", () => {
    plant("collab.live-room", "infra/room/kzkt");
    const printedIds = [
      ...RULES.map((rule) => rule.id),
      ...[...SOLVE_ISSUE_CATALOGUE, ...FILE_ISSUES].map((issue) => issue.ruleId),
    ];
    const staysOn = printedIds.filter((id) => {
      errorOutput.length = 0;
      configure(`ignore:\n  - ${id}\n`);
      if (run(["check"], write, { writeError }) === OK) return false;
      expect(writtenErrors()).toContain(`"${id}" cannot be switched off: `);
      return true;
    });

    expect(staysOn.sort()).toEqual([
      "kzkt.unreadable",
      "solve.did-not-converge",
      "solve.oscillates",
      "solve.request-class-source-missing",
      "solve.sync-cycle-latency-unbounded",
    ]);
  });

  it("says why an issue cannot be switched off", () => {
    plant("collab.live-room", "infra/room/kzkt");
    configure("ignore:\n  - solve.oscillates\n");

    expect(run(["check"], write, { writeError })).toBe(TOOL_ERROR);
    expect(writtenErrors()).toBe(
      'kzkt: kzkt.config.yaml: "solve.oscillates" cannot be switched off: the figures have no end value.\n',
    );
  });

  describe("an ignored id that a rule used to have", () => {
    const errors: string[] = [];
    const writeError = (text: string) => {
      errors.push(text);
    };

    beforeEach(() => {
      errors.length = 0;
      plant("checkout.fan-out", "infra/checkout/kzkt", underLoad);
      configure("ignore:\n  - datastore.hot-partition\n  - fanout.into-loaded-dependency\n");
    });

    it("is accepted, and says on stderr what the id is now", () => {
      expect(run(["check", "--format=human"], write, { writeError })).toBe(FOUND);
      expect(errors).toEqual([
        "kzkt: kzkt.config.yaml: `datastore.hot-partition` is now `datastore.hot-shard`. Change the name in the file.\n",
        "kzkt: kzkt.config.yaml: `fanout.into-loaded-dependency` is now `fan-out.into-loaded-dependency`. Change the name in the file.\n",
      ]);
    });

    it("leaves stdout as a report in every format", () => {
      expect(run(["check", "--format=human"], write, { writeError })).toBe(FOUND);
      expect(written()).toContain("(retry.without-timeout)");
      expect(written()).not.toContain("is now");

      output.length = 0;
      expect(run(["check", "--format=sarif"], write, { writeError })).toBe(FOUND);
      const sarif = JSON.parse(written()) as { version: string; runs: unknown[] };
      expect(sarif.version).toBe("2.1.0");
      expect(sarif.runs).toHaveLength(1);

      output.length = 0;
      expect(run(["check", "--format=github"], write, { writeError })).toBe(FOUND);
      expect(written()).not.toContain("is now");
    });

    it("still refuses an id that no rule ever had", () => {
      configure("ignore:\n  - datastore.hot-partition\n  - datastore.hot-partitions\n");

      expect(run(["check"], write, { writeError })).toBe(TOOL_ERROR);
      expect(errors.join("")).toContain("`datastore.hot-partitions`, which no rule declares");
      expect(errors.join("")).not.toContain("`datastore.hot-partition`,");
    });
  });

  /*
   * The same failure one level UP, and the one that was live: the guard was on
   * an `ignore` entry's CONTENTS while the key holding it could be misspelt
   * freely. `z.object` strips what it does not know and every member here is
   * optional, so `ignroe:` parsed to `{}` — the gate then blocked on everything
   * with nothing to say about why.
   */
  it("refuses a key it does not read, and names what it does", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt");
    configure("failOn: warn\nignroe:\n  - retry.without-timeout\n");

    expect(run(["check"], write, { writeError })).toBe(TOOL_ERROR);
    expect(writtenErrors()).toContain("`ignroe`");
    expect(writtenErrors()).toContain("`failOn`, `gateProfiles`, `ignore`");
  });

  /*
   * A key from a NEWER kzkt fails the same way, and that is the correct half.
   * Honouring what it can and ignoring the rest would run a weaker gate than
   * the file asks for — silently. `TOOL_ERROR` says the tool could not do its
   * job, which is the distinction this CLI opens with.
   */
  it("refuses a key that needs a newer build, rather than running a weaker gate", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt");
    configure("requireTimeouts: true\n");

    expect(run(["check"], write, { writeError })).toBe(TOOL_ERROR);
    expect(writtenErrors()).toContain("needs a newer kzkt");
  });

  // A ZodError's own message is a JSON array of issues, and the user here
  // hand-wrote the file that failed.
  it("names the field when a value is wrong, rather than dumping issues", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt");
    configure("failOn: banana\n");

    expect(run(["check"], write, { writeError })).toBe(TOOL_ERROR);
    expect(writtenErrors()).toContain("`failOn`");
    expect(writtenErrors()).not.toContain("[");
  });

  it("takes `failOn` from the config, and lets a flag override it", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt", underLoad);
    configure("failOn: never\n");

    expect(run(["check", "--format=human"], write)).toBe(OK);
    output.length = 0;
    expect(run(["check", "--fail-on=error", "--format=human"], write)).toBe(FOUND);
  });

  it("refuses a gate profile the workload does not declare", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt");
    configure("gateProfiles:\n  - black-friday\n");

    expect(run(["check"], write, { writeError })).toBe(TOOL_ERROR);
    expect(writtenErrors()).toContain("black-friday");
  });

  it("says which profile produced an issue when the config names one", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt", (text) =>
      text.replace(
        /^workload:\n/m,
        "workload:\n  profiles:\n    peak:\n      label: Peak\n      rps: 40000\n",
      ),
    );
    configure("gateProfiles:\n  - peak\n");

    expect(run(["check", "--format=human"], write)).toBe(FOUND);
    expect(written()).toContain("[peak]");
  });
});

describe("kzkt fmt", () => {
  it("refuses a file it cannot read, names it, and goes on with the others", () => {
    plant("checkout.fan-out", "kzkt");
    const design = planted("checkout.fan-out", "kzkt");
    writeFileSync(design, readFileSync(design, "utf8").replace("fanout: 3", '"fanout": 3'), "utf8");
    mkdirSync(join(sandbox.repo, "old"), { recursive: true });
    writeFileSync(join(sandbox.repo, "old", "old.design.yaml"), "schema: sdc/design@7\n", "utf8");

    expect(run(["fmt"], write)).toBe(FOUND);
    expect(written()).toContain("Refused:");
    expect(written()).toMatch(/old\/old\.design\.yaml: schema — this file is from before/);
    expect(readFileSync(design, "utf8")).not.toContain('"fanout"');
  });

  it("passes --check on the golden files, which are already canonical", () => {
    plant("maximal", "kzkt");

    expect(run(["fmt", "--check"], write)).toBe(OK);
    expect(written()).toContain("already in canonical form");
  });

  it("rewrites a hand-formatted file, and is then idempotent", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt");
    const design = planted("checkout.fan-out", "infra/checkout/kzkt");
    // Flow style and a quoted key: legal YAML, not what the format writes.
    writeFileSync(design, readFileSync(design, "utf8").replace("fanout: 3", '"fanout": 3'), "utf8");

    expect(run(["fmt"], write)).toBe(OK);
    expect(written()).toContain("infra/checkout/kzkt/checkout.fan-out.design.yaml");

    output.length = 0;
    expect(run(["fmt", "--check"], write)).toBe(OK);
    expect(written()).toContain("already in canonical form");
  });

  it("carries the workload and the layout through a rewrite", () => {
    // `fromDesignDocument` leaves the workload behind on purpose — invariant 4
    // — so `fmt` has to hand it back explicitly, and a rewrite that forgot
    // would delete somebody's traffic and call it formatting. The idempotence
    // test above cannot see that: a file with no workload is canonical too.
    plant("checkout.fan-out", "infra/checkout/kzkt");
    const design = planted("checkout.fan-out", "infra/checkout/kzkt");
    writeFileSync(design, readFileSync(design, "utf8").replace("fanout: 3", '"fanout": 3'), "utf8");

    expect(run(["fmt"], write)).toBe(OK);

    const rewritten = readFileSync(design, "utf8");
    expect(rewritten).toContain("workload:");
    expect(rewritten).toContain("rps: 1200");
    expect(rewritten).toContain("layout:");
  });

  it("removes a route that names no edge, which only the formatter does", () => {
    // F1 in the Phase 52 record: an edge deleted before `2d755ad` left its route behind.
    plant("checkout.fan-out", "infra/checkout/kzkt");
    const design = planted("checkout.fan-out", "infra/checkout/kzkt");
    const text = readFileSync(design, "utf8");
    const stray = "  gone-edge:\n    from:\n      side: right\n";
    const withStray = text.includes("\nroutes:\n")
      ? text.replace("\nroutes:\n", `\nroutes:\n${stray}`)
      : `${text.endsWith("\n") ? text : `${text}\n`}routes:\n${stray}`;
    writeFileSync(design, withStray, "utf8");

    expect(run(["fmt", "--check"], write)).toBe(FOUND);
    expect(run(["fmt"], write)).toBe(OK);
    expect(readFileSync(design, "utf8")).not.toContain("gone-edge");

    output.length = 0;
    expect(run(["fmt", "--check"], write)).toBe(OK);
  });

  it("exits 1 under --check when something would change, and writes nothing", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt");
    const design = planted("checkout.fan-out", "infra/checkout/kzkt");
    const before = readFileSync(design, "utf8");
    writeFileSync(design, before.replace("fanout: 3", '"fanout": 3'), "utf8");
    const handEdited = readFileSync(design, "utf8");

    expect(run(["fmt", "--check"], write)).toBe(FOUND);
    expect(readFileSync(design, "utf8")).toBe(handEdited);
  });

  /**
   * A16: `--check <path>` read the path as the flag's value, so the tree was
   * formatted in place and the command exited 0. `prettier --check <path>` is
   * the shape everybody types.
   */
  it("takes --check before the path as readily as after it, and writes nothing", () => {
    plant("checkout.fan-out", "infra/checkout/kzkt");
    const design = planted("checkout.fan-out", "infra/checkout/kzkt");
    const before = readFileSync(design, "utf8");
    writeFileSync(design, before.replace("fanout: 3", '"fanout": 3'), "utf8");
    const handEdited = readFileSync(design, "utf8");

    expect(run(["fmt", "--check", design], write)).toBe(FOUND);
    expect(readFileSync(design, "utf8")).toBe(handEdited);
    expect(run(["fmt", design, "--check"], write)).toBe(FOUND);
    expect(readFileSync(design, "utf8")).toBe(handEdited);
  });
});

describe("kzkt version", () => {
  it("prints all three, because a bug report without them is a guess", () => {
    expect(run(["version"], write)).toBe(OK);
    expect(written()).toMatch(/^kzkt \d+\.\d+\.\d+\nregistry [0-9a-f]{8}\nrules [0-9a-f]{8}\n$/);
  });
});

describe("the command line itself", () => {
  it("prints usage and succeeds with no arguments", () => {
    expect(run([], write)).toBe(OK);
    expect(written()).toContain("kzkt check");
  });

  it("exits 2 on a command it does not have", () => {
    expect(run(["deploy"], write)).toBe(TOOL_ERROR);
  });

  it("exits 2 on a format it does not have", () => {
    expect(run(["check", "--format=xml"], write, { writeError })).toBe(TOOL_ERROR);
    expect(writtenErrors()).toContain("--format does not take `xml`.");
  });
});

describe("the first run of the command line", () => {
  it.each(["-h", "--help", "help", "deploy --help"])(
    "answers `kzkt %s` with the list of commands and exit 0",
    (line) => {
      expect(run(line.split(" "), write, { writeError })).toBe(OK);
      expect(written()).toContain("kzkt diff <base>");
      expect(written()).toContain("kzkt help [command]");
      expect(writtenErrors()).toBe("");
    },
  );

  it("answers `--version` as `version` does", () => {
    expect(run(["--version"], write, { writeError })).toBe(OK);
    expect(written()).toMatch(/^kzkt \d+\.\d+\.\d+\nregistry /);
  });

  it.each(["deploy", "check --format=xml", "check --bogus", "diff", "check"])(
    "puts the error of `kzkt %s` on stderr, and nothing on stdout",
    (line) => {
      const argv = line.split(" ");

      expect(run(argv, write, { writeError })).toBe(TOOL_ERROR);
      expect(writtenErrors()).toContain("kzkt");
      expect(written()).toBe("");
    },
  );

  it("says how many designs `check` read", () => {
    plant("collab.live-room", "infra/room/kzkt");
    plant("checkout.fan-out", "infra/checkout/kzkt");

    run(["check", "--format=human"], write);

    expect(written()).toContain("2 designs read.");
  });
});

describe("the help of each command", () => {
  const commands = [...DECLARED_FLAGS.keys()];

  it("is there for each command, and for no other word", () => {
    expect([...COMMAND_HELP.keys()]).toEqual(commands);
  });

  it.each(commands)("`kzkt %s` names exactly the flags that the command takes", (command) => {
    run(["help", command], write, { writeError });
    const namedFlags = [...written().matchAll(/^ {2}--([a-z-]+)/gm)].map(([, name]) => name);

    expect(namedFlags).toEqual(DECLARED_FLAGS.get(command));
  });

  it.each(commands)("answers `help %s`, `--help` and `-h` with one text", (command) => {
    const asked = [
      ["help", command],
      [command, "--help"],
      [command, "-h"],
    ];
    const answers = asked.map((argv) => {
      output.length = 0;
      expect(run(argv, write, { writeError })).toBe(OK);
      return written();
    });

    expect(new Set(answers)).toEqual(new Set([COMMAND_HELP.get(command)]));
    expect(writtenErrors()).toBe("");
  });

  it("reads `--help` after a path as help for the command", () => {
    run(["check", "designs", "--help"], write);

    expect(written()).toBe(COMMAND_HELP.get("check"));
  });

  it("exits 2 on a command that it has no help for", () => {
    expect(run(["help", "deploy"], write, { writeError })).toBe(TOOL_ERROR);
    expect(writtenErrors()).toContain("there is no command `deploy`.");
    expect(written()).toBe("");
  });
});

describe("a flag that a command does not declare", () => {
  it.each([
    ["check", "--bogus"],
    ["diff", "--fail-on=never"],
    ["solve", "--format=human"],
    ["explain", "--check"],
    ["fmt", "--format=human"],
    ["version", "--check"],
  ])("makes `kzkt %s %s` exit 2 and name the flag", (command, flag) => {
    plant("collab.live-room", "infra/room/kzkt");

    expect(run([command, flag, "infra"], write, { writeError })).toBe(TOOL_ERROR);
    expect(writtenErrors()).toContain(`\`kzkt ${command}\` has no flag \`${flag.split("=")[0]}\`.`);
    expect(writtenErrors()).toContain(`kzkt help ${command} `);
  });

  it("still reads each flag that its command declares", () => {
    plant("collab.live-room", "infra/room/kzkt");
    const base = join(sandbox.repo, "base");
    mkdirSync(base);

    expect(run(["check", "--format=human", "--fail-on=warn"], write, { writeError })).toBe(OK);
    expect(run(["check", "--format", "sarif", "--fail-on", "never"], write)).toBe(OK);
    expect(run(["diff", base, "--format=human"], write)).toBe(OK);
    expect(run(["fmt", "--check"], write)).toBe(OK);
    expect(writtenErrors()).not.toContain("has no flag");
  });
});

describe("a mistake", () => {
  /** What the command says on stderr, and its exit code. */
  const refuse = (line: string) => {
    const code = run(line.split(" "), write, { writeError });
    return { code, said: writtenErrors() };
  };

  it.each([
    [
      "chek",
      "there is no command `chek`.\nDid you mean `kzkt check`?\nkzkt help lists the commands.",
    ],
    ["deploy", "there is no command `deploy`.\nkzkt help lists the commands."],
    [
      "help chek",
      "there is no command `chek`.\nDid you mean `kzkt check`?\nkzkt help lists the commands.",
    ],
    [
      "check --fail-of",
      "`kzkt check` has no flag `--fail-of`.\nDid you mean `--fail-on`?\nkzkt help check lists its flags.",
    ],
    ["check --bogus", "`kzkt check` has no flag `--bogus`.\nkzkt help check lists its flags."],
    [
      "solve --format=human",
      "`kzkt solve` has no flag `--format`.\nkzkt help solve says what it does.",
    ],
    [
      "check --format sarf",
      "--format does not take `sarf`.\nDid you mean `sarif`?\nkzkt help check lists its values.",
    ],
    [
      "check --fail-on=eror",
      "--fail-on does not take `eror`.\nDid you mean `error`?\nkzkt help check lists its values.",
    ],
    ["check --format", "--format needs a value.\nkzkt help check lists its values."],
    [
      "diff . --format=markdwn",
      "--format does not take `markdwn`.\nDid you mean `markdown`?\nkzkt help diff lists its values.",
    ],
  ])("of `kzkt %s` exits 2 and says what to type", (line, said) => {
    expect(refuse(line)).toEqual({ code: TOOL_ERROR, said: `kzkt: ${said}\n` });
    expect(written()).toBe("");
  });

  const skipped = "It does not look in node_modules, .git, .next, dist or build.";

  it("of `check` where there is no design says where it looked, on stderr, and exits 2", () => {
    expect(refuse("check")).toEqual({
      code: TOOL_ERROR,
      said: `kzkt: no design found in ${process.cwd()}.\nkzkt reads the files that end in\n.design.yaml and have a \`schema:\` line,\nin this folder and below.\n${skipped}\nGive a path: kzkt check designs\n`,
    });
    expect(written()).toBe("");
  });

  it("of `solve` where there is no design says the same on stdout, and exits 0", () => {
    expect(run(["solve"], write, { writeError })).toBe(OK);

    expect(written()).toBe(
      `No design found in ${process.cwd()}.\nkzkt reads the files that end in\n.design.yaml and have a \`schema:\` line,\nin this folder and below.\n${skipped}\nGive a path: kzkt solve designs\n`,
    );
    expect(writtenErrors()).toBe("");
  });

  it("of `diff` where neither tree has a design says where it looked, and exits 0", () => {
    mkdirSync(join(sandbox.repo, "base"));
    const folders = [process.cwd(), join(process.cwd(), "base")];

    expect(run(["diff", "base", "--format=human"], write, { writeError })).toBe(OK);

    expect(written()).toBe(
      `No design found in ${folders.join(" or ")}.\nkzkt reads the files that end in\n.design.yaml and have a \`schema:\` line,\nin those folders and below.\n${skipped}\nGive a path: kzkt diff base designs\n`,
    );
    expect(writtenErrors()).toBe("");
  });

  it("names the paths that were given, and asks for no other", () => {
    mkdirSync(join(sandbox.repo, "infra"));

    expect(refuse("check infra").said).toBe(
      `kzkt: no design found in infra.\nkzkt reads the files that end in\n.design.yaml and have a \`schema:\` line.\n${skipped}\n`,
    );
  });

  it("keeps a comment on a pull request free of the folders of a runner", () => {
    mkdirSync(join(sandbox.repo, "base"));

    run(["diff", "base", "--format=markdown"], write);

    expect(written()).toBe(
      "### KZKT\n\nNo design found. kzkt reads the files that end in `.design.yaml` and have a `schema:` line.\n",
    );
  });
});

describe("the published tree", () => {
  it("ships the registry corpus, so the rules are readable by whoever runs them", () => {
    // A package whose rules nobody can read is the thing the open-source
    // decision was made to avoid.
    const packaged = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "..", "..", "packages", "kzkt", "package.json"),
        "utf8",
      ),
    ) as { files: string[]; bin: Record<string, string>; license: string };

    expect(packaged.files).toContain("registry");
    expect(packaged.bin["kzkt"]).toBeDefined();
    expect(packaged.license).toBe("Apache-2.0");
  });

  it("publishes the bundle rather than the source it is built from", () => {
    // `dist/` is gitignored and built by `pnpm build:package`. What is asserted
    // here is that the manifest reaches it through the committed `bin/kzkt.js`, which a
    // fresh clone has before any build — a `files` list naming `src`
    // would ship TypeScript that `npx kzkt` cannot run, which is exactly the
    // failure the bundle step exists to prevent.
    const packaged = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "..", "..", "packages", "kzkt", "package.json"),
        "utf8",
      ),
    ) as { files: string[]; bin: Record<string, string>; main: string };

    expect(packaged.bin["kzkt"]).toBe("./bin/kzkt.js");
    expect(packaged.main).toBe("./dist/index.js");
    expect(packaged.files).toContain("bin");
    expect(packaged.files).toContain("dist");
    expect(packaged.files).not.toContain("src");
  });
});

describe("what `fmt` must not get wrong", () => {
  const unformatted = (text: string) => `# a note\n${text}`;

  it("writes nothing under `--check=true`, as under `--check`", () => {
    plant("collab.live-room", "kzkt", unformatted);
    const before = readFileSync(planted("collab.live-room", "kzkt"), "utf8");

    expect(run(["fmt", "--check=true"], write)).toBe(FOUND);
    expect(readFileSync(planted("collab.live-room", "kzkt"), "utf8")).toBe(before);
  });

  it("keeps the stamp of a file that it rewrites", () => {
    const STAMP = "meta:\n  writtenBy: kzkt@0.1.0\n  migratedFrom: sdc/design@2\n";
    plant("collab.live-room", "kzkt", (text) => unformatted(`${text}${STAMP}`));

    expect(run(["fmt"], write)).toBe(OK);

    const rewritten = readFileSync(planted("collab.live-room", "kzkt"), "utf8");
    expect(rewritten).not.toContain("# a note");
    expect(rewritten).toContain("writtenBy: kzkt@0.1.0");
    expect(rewritten).toContain("migratedFrom: sdc/design@2");
  });

  it("names a refused file, and does not say that all is canonical", () => {
    plant("collab.live-room", "kzkt", (text) => text.replace("nodes:", "nodes: 3\nextra:"));

    expect(run(["fmt", "--check"], write)).toBe(FOUND);
    expect(written()).toMatch(/^Refused:\n {2}kzkt\/collab\.live-room\.design\.yaml: /);
  });
});

describe("a run that cannot be trusted", () => {
  const newer = (text: string) => text.replace("kzkt/design@1", "kzkt/design@99");

  it.each(["check", "solve"])(
    "exits 2 from `%s` where one design of two is from a newer build",
    (command) => {
      plant("collab.live-room", "kzkt");
      plant("feed.read-path", "kzkt", newer);

      expect(run([command], write)).toBe(TOOL_ERROR);
    },
  );

  it("refuses a `--fail-on` value that it does not know", () => {
    plant("checkout.fan-out", "kzkt");

    expect(run(["check", "--fail-on=eror"], write, { writeError })).toBe(TOOL_ERROR);
    expect(writtenErrors()).toContain("--fail-on does not take `eror`.");
    expect(written()).toBe("");
  });

  it("gives each issue the line of its node or edge in the file", () => {
    plant("checkout.fan-out", "kzkt");

    run(["check", "--format=github"], write);

    expect(written()).toMatch(/^::(error|warning|notice) file=kzkt\/[^,]+,line=\d+/m);
  });
});
