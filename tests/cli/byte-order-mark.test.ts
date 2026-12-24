import { run } from "kzkt/cli/main";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * A design file that starts with a byte-order mark, as Notepad and Windows PowerShell save one.
 * FORMAT §2: a reader "MUST NOT skip that file in silence".
 */

const BYTE_ORDER_MARK = "\uFEFF";

const GOLDEN = join(import.meta.dirname, "..", "format", "golden", "checkout.fan-out.design.yaml");

const OK = 0;
const FOUND = 1;

const GOOD = readFileSync(GOLDEN, "utf8");
/** A call to a node that the design does not have. */
const BROKEN = GOOD.replace(/(\n {4}to:\n {6}nodeId: ).+/, "$1nowhere");

const sandbox = { repo: "", cwd: "" };

const cli = (...args: string[]) => {
  const said: string[] = [];
  const exitCode = run(args, (text) => said.push(text), {
    writeError: (text) => said.push(text),
  });
  return { exitCode, said: said.join("") };
};

const save = (name: string, text: string) => {
  writeFileSync(join(sandbox.repo, name), text, "utf8");
};

beforeEach(() => {
  sandbox.repo = mkdtempSync(join(tmpdir(), "kzkt-bom-"));
  sandbox.cwd = process.cwd();
  process.chdir(sandbox.repo);
});

afterEach(() => {
  process.chdir(sandbox.cwd);
  rmSync(sandbox.repo, { recursive: true, force: true });
});

describe("a design file with a byte-order mark", () => {
  it("does not hide from `check` in a folder", () => {
    save("good.design.yaml", GOOD);
    save("broken.design.yaml", `${BYTE_ORDER_MARK}${BROKEN}`);

    const { exitCode, said } = cli("check");

    expect(said).toContain("broken.design.yaml");
    expect(exitCode).toBe(FOUND);
  });

  it("is read when a person names it", () => {
    save("good.design.yaml", GOOD);
    const plain = cli("check", "good.design.yaml");
    save("good.design.yaml", `${BYTE_ORDER_MARK}${GOOD}`);

    expect(cli("check", "good.design.yaml")).toEqual(plain);
  });

  it("is not in canonical form, and `fmt` removes the mark and nothing else", () => {
    save("good.design.yaml", GOOD);
    cli("fmt");
    const canonical = readFileSync(join(sandbox.repo, "good.design.yaml"), "utf8");
    save("good.design.yaml", `${BYTE_ORDER_MARK}${canonical}`);

    expect(cli("fmt", "--check").exitCode).toBe(FOUND);
    expect(cli("fmt").exitCode).toBe(OK);
    expect(readFileSync(join(sandbox.repo, "good.design.yaml"), "utf8")).toBe(canonical);
  });
});
