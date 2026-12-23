import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const identifierPattern = /[A-Za-z_$][A-Za-z0-9_$]*/g;
const singleNamePattern = /^["']?[A-Za-z_$][A-Za-z0-9_$.\-*]*(\(\))?["']?$/;
const codeFolders = ["packages", "src", "tests", "scripts"];
const codeExtensions = /\.(ts|tsx|mts|js|mjs|json|yaml|yml|css)$/;

interface MissingName {
  readonly line: number;
  readonly term: string;
  readonly name: string;
}

function readCells(row: string): string[] {
  return row
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
}

interface Table {
  readonly firstLine: number;
  readonly rows: string[];
}

function collectTables(lines: readonly string[]): Table[] {
  return lines.reduce<Table[]>((tables, line, index) => {
    if (!line.startsWith("|")) return tables;
    const previous = tables[tables.length - 1];
    const continues =
      previous !== undefined && previous.firstLine + previous.rows.length === index + 1;
    if (previous !== undefined && continues) {
      previous.rows.push(line);
      return tables;
    }
    return [...tables, { firstLine: index + 1, rows: [line] }];
  }, []);
}

function collectIdentifiers(text: string): Set<string> {
  return new Set(text.match(identifierPattern) ?? []);
}

function collectRenameTableIdentifiers(glossary: string): Set<string> {
  const renameSections = glossary
    .split(/^(?=### )/m)
    .filter((section) =>
      /^### (Names that change|Keys and rule ids that step 6 renames)/.test(section),
    );
  return collectIdentifiers(renameSections.join("\n"));
}

/**
 * A name in the "In code" column is found when each of its identifiers is in the code or in a
 * rename table. A fragment that starts with a capital, such as `Px`, may also be the end of one.
 */
export function findMissingCodeNames(
  glossary: string,
  codeIdentifiers: ReadonlySet<string>,
): MissingName[] {
  const renamed = collectRenameTableIdentifiers(glossary);
  const lines = glossary.split("\n");
  const knownIdentifiers = [...codeIdentifiers];
  const isKnown = (identifier: string): boolean =>
    codeIdentifiers.has(identifier) ||
    renamed.has(identifier) ||
    (/^[A-Z]/.test(identifier) && knownIdentifiers.some((known) => known.endsWith(identifier)));

  return collectTables(lines).flatMap((table) => {
    const column = readCells(table.rows[0] ?? "").indexOf("In code");
    if (column === -1) return [];

    return table.rows.slice(2).flatMap((row, rowIndex) => {
      const cells = readCells(row);
      const names = [...(cells[column] ?? "").matchAll(/`([^`]+)`/g)].map(
        (match) => match[1] ?? "",
      );
      return names
        .filter((name) => singleNamePattern.test(name))
        .filter((name) => !(name.match(identifierPattern) ?? []).every(isKnown))
        .map((name) => ({ line: table.firstLine + rowIndex + 2, term: cells[0] ?? "", name }));
    });
  });
}

const trackedCodeFiles = execFileSync("git", ["ls-files", ...codeFolders], {
  cwd: repositoryRoot,
  encoding: "utf8",
})
  .split("\n")
  .filter(
    (file) =>
      codeExtensions.test(file) &&
      !file.endsWith("generated.ts") &&
      file !== "tests/docs/glossary-code-names.test.ts",
  );

describe("the code names of the glossary", () => {
  it("reads the code, which has the names that the glossary says", () => {
    const codeIdentifiers = collectIdentifiers(
      trackedCodeFiles
        .map((file) => readFileSync(path.join(repositoryRoot, file), "utf8"))
        .join("\n"),
    );
    const glossary = readFileSync(path.join(repositoryRoot, "docs/reference/GLOSSARY.md"), "utf8");

    expect(codeIdentifiers.size).toBeGreaterThan(5000);
    expect(findMissingCodeNames(glossary, codeIdentifiers)).toEqual([]);
  });

  describe("the check itself", () => {
    const glossary = [
      "| Term   | In code                | On screen |",
      "| ------ | ---------------------- | --------- |",
      "| one    | `getThing`, `GoneName` | —         |",
      "| two    | `OldName`, `Px`        | —         |",
      "",
      "### Names that change",
      "",
      "| Term | In code | Becomes |",
      "| ---- | ------- | ------- |",
      "| old  | `OldName` | `NewName` |",
    ].join("\n");
    const code = new Set(["getThing", "latencyPx"]);

    it("reports a name that no code has, with its line and its term", () => {
      expect(findMissingCodeNames(glossary, code)).toEqual([
        { line: 3, term: "one", name: "GoneName" },
      ]);
    });

    it("accepts a name of a rename table, and the end of a longer name", () => {
      const names = findMissingCodeNames(glossary, code).map((missing) => missing.name);

      expect(names).not.toContain("OldName");
      expect(names).not.toContain("Px");
    });
  });
});
