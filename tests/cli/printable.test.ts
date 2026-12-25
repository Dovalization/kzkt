import { run } from "kzkt/cli/main";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * The command line on a file that a stranger wrote, in a CI job. A runner reads each line of
 * stdout and of stderr, and acts on one that starts with `::`.
 */

const STARTER = readFileSync(
  join(import.meta.dirname, "..", "format", "golden", "checkout.fan-out.design.yaml"),
  "utf8",
);

const COMMAND = "::error file=README.md,line=1::a line that no rule wrote";
const WITH_A_COMMAND = JSON.stringify(`x\n${COMMAND}`);
const CLEAR_SCREEN = "\u001b[2J";

const sandbox = { repo: "", cwd: "" };
const output: string[] = [];
const errors: string[] = [];
const kzkt = (argv: string[], isColour = false) => {
  run(argv, (text) => output.push(text), { isColour, writeError: (text) => errors.push(text) });
  return `${output.join("")}${errors.join("")}`;
};

const plant = (path: string, text: string) => {
  const file = join(sandbox.repo, path);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text, "utf8");
};

/** The starter with one more node, whose id and label the case names. */
const withNode = (id: string, label = "Extra") =>
  STARTER.replace(
    "nodes:\n",
    `nodes:\n  ${JSON.stringify(id)}:\n    componentId: app-server\n    label: ${JSON.stringify(label)}\n    replicas: 1\n`,
  );

const commandLines = (text: string) => text.split("\n").filter((line) => /^\s*::/.test(line));

/** The lines with a pipe that are not a row of three cells, where text of a file made a cell. */
const strayPipeLines = (text: string) =>
  text.split("\n").filter((line) => line.includes("|") && !/^(?:\|[^|]*){3}\|$/.test(line));

beforeEach(() => {
  sandbox.repo = mkdtempSync(join(tmpdir(), "kzkt-print-"));
  sandbox.cwd = process.cwd();
  process.chdir(sandbox.repo);
  output.length = 0;
  errors.length = 0;
});

afterEach(() => {
  process.chdir(sandbox.cwd);
  rmSync(sandbox.repo, { recursive: true, force: true });
});

describe("text of a file, as it goes out", () => {
  it.each([
    ["a rule id of the config", `ignore:\n  - ${WITH_A_COMMAND}\n`],
    ["a key of the config", `${WITH_A_COMMAND}: 1\n`],
  ])("is no workflow command from %s", (_name, config) => {
    plant("kzkt/shop.design.yaml", STARTER);
    plant("kzkt.config.yaml", config);

    const text = kzkt(["check", "--format=github"]);

    expect(text).toContain("a line that no rule wrote");
    expect(commandLines(text).filter((line) => line.includes("README"))).toEqual([]);
  });

  it.each([
    ["a file name under `fmt --check`", ["fmt", "--check"], `shop\n${COMMAND}`, `${STARTER}\n\n`],
    ["a node id under `solve`", ["solve"], "shop", withNode(`x\n${COMMAND}`)],
    [
      "a title under `solve`",
      ["solve"],
      "shop",
      STARTER.replace(/^title: .*$/m, `title: ${JSON.stringify(COMMAND)}`),
    ],
  ])("is no workflow command from %s", (_name, argv, file, design) => {
    plant(`kzkt/${file}.design.yaml`, design);

    const text = kzkt(argv);

    expect(text).toContain("a line that no");
    expect(commandLines(text)).toEqual([]);
  });

  it("is no workflow command from the name of a node in the comment of `diff`", () => {
    plant("base/kzkt/shop.design.yaml", STARTER);
    plant("head/kzkt/shop.design.yaml", withNode("x", `x\n${COMMAND}`));
    process.chdir("head");

    const text = kzkt(["diff", "../base", "--format=markdown"]);

    expect(text).toContain("a line that no rule wrote");
    expect(commandLines(text)).toEqual([]);
  });

  it("opens no tag and no comment in the Markdown of `diff`", () => {
    plant("base/kzkt/shop.design.yaml", STARTER);
    plant("head/kzkt/shop.design.yaml", withNode("x", "x <!-- | y"));
    plant("head/kzkt/<details>.design.yaml", STARTER);
    process.chdir("head");

    const text = kzkt(["diff", "../base", "--format=markdown"]);

    expect(text).toContain("Added: x &lt;!-- &#124; y.");
    expect(text).toContain("kzkt/&lt;details&gt;.design.yaml");
    expect(text).not.toMatch(/<!--|<details/);
    expect(strayPipeLines(text)).toEqual([]);
  });

  it("opens no tag in the Markdown of a line that nothing reads", () => {
    plant("base/kzkt/shop.design.yaml", STARTER);
    const key = JSON.stringify("<!-- x | y");
    const text = withNode("extra").replace("    replicas: 1\n", `    replicas: 1\n    ${key}: 1\n`);
    plant("head/kzkt/shop.design.yaml", text);
    process.chdir("head");

    const report = kzkt(["diff", "../base", "--format=markdown"]);

    expect(report).toContain("`&lt;!-- x &#124; y` has no effect.");
    expect(report).not.toMatch(/<!--/);
    expect(strayPipeLines(report)).toEqual([]);
  });

  it("shows a control sequence as an escape, and keeps the colours of a terminal", () => {
    plant("kzkt/shop.design.yaml", STARTER.replace(/^title: .*$/m, `title: "Ré\\x1b[2Jsumé"`));

    const text = kzkt(["solve"], true);

    expect(text).toContain("Ré\\u001b[2Jsumé");
    expect(text).not.toContain(CLEAR_SCREEN);
    expect(text).toContain("\u001b[");
  });

  it("keeps the annotations of the GitHub format, and a SARIF report that parses", () => {
    plant("kzkt/shop\u007f.design.yaml", STARTER);

    expect(commandLines(kzkt(["check", "--format=github"])).length).toBeGreaterThan(0);

    output.length = 0;
    const report: unknown = JSON.parse(kzkt(["check", "--format=sarif"]));
    expect(JSON.stringify(report)).toContain("shop\u007f.design.yaml");
  });
});

describe("a design file that is a symbolic link", () => {
  const UNFORMATTED = `# a note\n${STARTER}`;
  const read = (path: string) => readFileSync(join(sandbox.repo, path), "utf8");
  const link = (target: string, path: string) => {
    mkdirSync(join(sandbox.repo, path, ".."), { recursive: true });
    symlinkSync(join(sandbox.repo, target), join(sandbox.repo, path));
  };

  it("is not written by `fmt` where the link leads out of the folder, and is named", () => {
    plant("elsewhere/shop.design.yaml", UNFORMATTED);
    plant("repo/stored/shop.yaml", UNFORMATTED);
    link("elsewhere/shop.design.yaml", "repo/kzkt/out.design.yaml");
    link("repo/stored/shop.yaml", "repo/kzkt/in.design.yaml");
    link("elsewhere", "repo/linked");
    process.chdir("repo");
    const fmt = (...argv: string[]) => {
      output.length = 0;
      const exitCode = run(["fmt", ...argv], (text) => output.push(text));
      return { exitCode, text: output.join("") };
    };

    // It only reads, so it goes on as before.
    expect(fmt("--check").text).toContain("Not in canonical form:\n  kzkt/");

    for (const argv of [[], ["linked"]]) {
      const { exitCode, text } = fmt(...argv);
      expect(exitCode).toBe(1);
      expect(text).toMatch(/Refused:\n {2}\S+\.design\.yaml: a symbolic link leads out/);
    }
    expect(read("elsewhere/shop.design.yaml")).toBe(UNFORMATTED);
    expect(read("repo/stored/shop.yaml")).toBe(STARTER);

    plant("elsewhere/shop.design.yaml", STARTER);
    expect(fmt()).toEqual({ exitCode: 0, text: "Nothing to rewrite.\n" });
  });
});
