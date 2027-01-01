import { run } from "kzkt/cli/main";
import { findUnreadDesign, formatUnreadDesign } from "kzkt/cli/unread-design";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * A design that loses its `schema:` line is skipped by discovery, so a gate would pass over it
 * without a word. FORMAT §2 lets a reader name such a file.
 */

const OK = 0;
const TOOL_ERROR = 2;

const GOLDEN = join(import.meta.dirname, "..", "format", "golden");
const DESIGN = readFileSync(join(GOLDEN, "collab.live-room.design.yaml"), "utf8");
const [SCHEMA_LINE = ""] = DESIGN.split("\n");
const BARE = DESIGN.replace(`${SCHEMA_LINE}\n`, "");
const MISTYPED = DESIGN.replace(SCHEMA_LINE, "schema: kzkt/desing@1");

const LOST = "was not read: it has no `schema: kzkt/design@1` line.";
const LATER = " This can fail the check from kzkt 0.6.0.";

const sandbox = { repo: "", cwd: "" };

const plant = (path: string, text: string) => {
  mkdirSync(join(sandbox.repo, path, ".."), { recursive: true });
  writeFileSync(join(sandbox.repo, path), text, "utf8");
};

const runIn = (line: string) => {
  const output: string[] = [];
  const errors: string[] = [];
  const code = run(
    line.split(" "),
    (text) => {
      output.push(text);
    },
    {
      writeError: (text) => {
        errors.push(text);
      },
    },
  );
  return { code, output: output.join(""), errors: errors.join("") };
};

beforeEach(() => {
  sandbox.repo = mkdtempSync(join(tmpdir(), "kzkt-unread-"));
  sandbox.cwd = process.cwd();
  process.chdir(sandbox.repo);
});

afterEach(() => {
  process.chdir(sandbox.cwd);
  rmSync(sandbox.repo, { recursive: true, force: true });
});

describe("a file that looks like a design and is not one", () => {
  const sentenceFor = (text: string) => {
    const unread = findUnreadDesign("a.design.yaml", text);
    return unread && formatUnreadDesign(unread);
  };

  it("starts from a design that is read", () => {
    expect(SCHEMA_LINE).toBe("schema: kzkt/design@1");
    expect(sentenceFor(DESIGN)).toBeUndefined();
  });

  it.each([
    ["has lost its schema line", BARE, "it has no `schema: kzkt/design@1` line"],
    ["has a mistyped one", MISTYPED, "its `schema:` line says kzkt/desing@1"],
    [
      "has one that is indented",
      `meta:\n  ${SCHEMA_LINE}\n`,
      "its `schema:` line is indented, or is not in the first document",
    ],
    ["has a wrong kind", "schema: kzkt/dessign@1\n", "its `schema:` line says kzkt/dessign@1"],
  ])("is named where it %s", (_case, text, reason) => {
    expect(sentenceFor(text)).toBe(`a.design.yaml was not read: ${reason}.`);
  });

  it("gives the line of a mistyped schema key", () => {
    expect(findUnreadDesign("a.design.yaml", `# note\n${MISTYPED}`)?.line).toBe(2);
  });

  it("is not named where another tool owns it", () => {
    expect(sentenceFor("apiVersion: v1\nkind: ConfigMap\n")).toBeUndefined();
    expect(sentenceFor("schema: figma/design@1\n")).toBeUndefined();
    expect(sentenceFor("spec:\n  nodes: []\n")).toBeUndefined();
  });

  it("reads a line of very many spaces in a short time", () => {
    const spaces = " ".repeat(200_000);

    expect(sentenceFor(`schema: kzkt${spaces}x\n`)).toContain("its `schema:` line says kzkt");
    expect(sentenceFor(`schema:${spaces}kzkt/desing@1${spaces}\n`)).toBe(
      "a.design.yaml was not read: its `schema:` line says kzkt/desing@1.",
    );
  });

  it("reads a quoted value, a comment and a Windows line end", () => {
    expect(sentenceFor('schema: "kzkt/desing@1" # typo\r\n')).toBe(
      "a.design.yaml was not read: its `schema:` line says kzkt/desing@1.",
    );
  });

  it("gets one harmless line where it is another tool's and has a top-level `nodes` key", () => {
    expect(sentenceFor("nodes:\n  - name: worker-1\n")).toContain("was not read");
  });
});

describe("`kzkt` over a tree with a design that is not read", () => {
  beforeEach(() => {
    plant("good.design.yaml", DESIGN);
    plant("infra/bare.design.yaml", BARE);
  });

  it.each([
    ["check --format=human", LATER],
    ["solve", ""],
    ["fmt --check", ""],
  ])("`%s` names it on stderr and exits as before", (line, after) => {
    const { code, errors } = runIn(line);

    expect(code).toBe(OK);
    expect(errors).toBe(`kzkt: infra/bare.design.yaml ${LOST}${after}\n`);
  });

  it("names it from a folder and from a path that was given", () => {
    expect(runIn("check infra").errors).toContain(`kzkt: infra/bare.design.yaml ${LOST}${LATER}\n`);
    expect(runIn("check infra/bare.design.yaml").errors).toContain(
      `kzkt: infra/bare.design.yaml ${LOST}${LATER}\n`,
    );
  });

  it("is a warning on the pull request under GitHub", () => {
    plant("typo.design.yaml", MISTYPED);

    const { code, output } = runIn("check --format=github");

    expect(code).toBe(OK);
    expect(output).toContain(
      `::warning file=infra/bare.design.yaml::infra/bare.design.yaml ${LOST}${LATER}\n`,
    );
    expect(output).toContain("::warning file=typo.design.yaml,line=1::typo.design.yaml was not");
  });

  it("leaves SARIF a report that a program can parse", () => {
    const { output } = runIn("check --format=sarif");

    expect(() => JSON.parse(output) as unknown).not.toThrow();
  });

  it("is named where it is the one file, and `check` still finds no design", () => {
    const { code, errors } = runIn("check infra");

    expect(code).toBe(TOOL_ERROR);
    expect(errors).toContain("kzkt: no design found in infra.");
  });
});

describe("`kzkt diff` where a design lost its schema line", () => {
  beforeEach(() => {
    plant("base/good.design.yaml", DESIGN);
    plant("base/lost.design.yaml", DESIGN);
    plant("head/good.design.yaml", DESIGN);
    plant("head/lost.design.yaml", BARE);
    process.chdir(join(sandbox.repo, "head"));
  });

  it("says that the file was not read, and not that it was removed", () => {
    const { code, output } = runIn("diff ../base --format=human");

    expect(code).toBe(OK);
    expect(output).toContain(`lost.design.yaml ${LOST}`);
    expect(output).not.toContain("removed");
  });

  it("says so in the comment, and claims nothing about the whole", () => {
    const { output } = runIn("diff ../base --format=markdown");

    expect(output).toContain(
      "### In the files\n\n- lost.design.yaml was not read: it has no `schema: kzkt/design@1` line.",
    );
    expect(output).not.toContain("removed");
    expect(output).not.toContain("Nothing in this pull request changes");
  });

  it("says why a design that the head repairs shows as added", () => {
    plant("base/lost.design.yaml", BARE);
    plant("head/lost.design.yaml", DESIGN);

    const { output } = runIn("diff ../base --format=human");

    expect(output).toContain("lost.design.yaml — new here");
    expect(output.replace(/\s+/g, " ")).toContain(`The base's copy of lost.design.yaml ${LOST}`);
  });

  it("keeps a removed design apart from one that was not read", () => {
    rmSync("lost.design.yaml");

    expect(runIn("diff ../base --format=human").output).toContain("lost.design.yaml — removed");
  });
});
