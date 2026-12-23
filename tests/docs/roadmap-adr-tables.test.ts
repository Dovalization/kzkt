import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const decisionRecordsFolder = path.join(repositoryRoot, "docs/adr");

interface DecisionRecord {
  readonly number: string;
  readonly status: string;
  readonly supersededBy: string | undefined;
  readonly supersedes: string[];
}

interface ReversedRow {
  readonly reversed: string;
  readonly supersededBy: string;
}

const numberWords: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

function readDecisionRecords(): DecisionRecord[] {
  return readdirSync(decisionRecordsFolder)
    .filter((file) => /^\d{3}-.*\.md$/.test(file))
    .map((file) => {
      const text = readFileSync(path.join(decisionRecordsFolder, file), "utf8");
      return {
        number: file.slice(0, 3),
        status: /^status: (\w+)$/m.exec(text)?.[1] ?? "",
        supersededBy: /^superseded_by: "ADR-(\d{3})"$/m.exec(text)?.[1],
        supersedes: /^supersedes: "([^"]*)"$/m.exec(text)?.[1]?.match(/\d{3}/g) ?? [],
      };
    });
}

function readDesignDecisionsSection(): string {
  const roadmap = readFileSync(path.join(repositoryRoot, "ROADMAP.md"), "utf8");
  const start = roadmap.indexOf("## Design decisions");
  const end = roadmap.indexOf("\n## ", start + 1);
  return roadmap.slice(start, end);
}

function splitTables(section: string): { tables: string[][]; prose: string } {
  const blocks = section.split(/\n\n+/).map((block) => block.split("\n"));
  const isTable = (block: string[]): boolean => block.every((line) => line.startsWith("|"));
  return {
    tables: blocks.filter(isTable),
    prose: blocks
      .filter((block) => !isTable(block))
      .map((block) => block.join("\n"))
      .join("\n\n"),
  };
}

function readCells(row: string): string[] {
  return row
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
}

function readBodyRows(table: string[]): string[][] {
  return table.slice(2).map(readCells);
}

const records = readDecisionRecords();
const recordByNumber = new Map(records.map((record) => [record.number, record]));
const { tables, prose } = splitTables(readDesignDecisionsSection());
const reversedTable = tables.find((table) => readCells(table[0] ?? "")[0] === "Reversed");
const directionTables = tables.filter((table) => readCells(table[0] ?? "")[0] === "ADR");
const reversedRows: ReversedRow[] = readBodyRows(reversedTable ?? []).map((cells) => ({
  reversed: cells[0]?.slice(0, 3) ?? "",
  supersededBy: cells[1]?.slice(0, 3) ?? "",
}));

describe("the ADR tables of ROADMAP.md against the decision records", () => {
  it("reads the three tables and the records", () => {
    expect(records.length).toBeGreaterThan(40);
    expect(directionTables).toHaveLength(2);
    expect(reversedRows.length).toBeGreaterThan(0);
  });

  it("lists in the reversed table every record that is superseded, and no other", () => {
    const superseded = records
      .filter((record) => record.status === "superseded")
      .map((record) => `${record.number} by ${record.supersededBy}`);
    const listed = reversedRows.map((row) => `${row.reversed} by ${row.supersededBy}`);

    expect([...listed].sort()).toEqual([...superseded].sort());
  });

  it("says the same thing on both records of a replacement", () => {
    const missingOnReplacement = records
      .filter((record) => record.supersededBy !== undefined)
      .filter(
        (record) =>
          !recordByNumber.get(record.supersededBy ?? "")?.supersedes.includes(record.number),
      )
      .map((record) => `${record.number} names ${record.supersededBy}, which does not name it`);
    const missingOnOriginal = records.flatMap((record) =>
      record.supersedes
        .filter((original) => recordByNumber.get(original)?.supersededBy !== record.number)
        .map((original) => `${record.number} supersedes ${original}, which does not name it`),
    );

    expect([...missingOnReplacement, ...missingOnOriginal]).toEqual([]);
  });

  it("says in the sentence above the reversed table how many rows it has", () => {
    const word = /\*\*(\w+) decisions were reversed/.exec(prose)?.[1]?.toLowerCase() ?? "";

    expect(numberWords[word]).toBe(reversedRows.length);
  });

  it("names in the other two tables and in the sentence of the rest only records that stand", () => {
    const named = [
      ...directionTables.flatMap((table) => readBodyRows(table).map((cells) => cells[0] ?? "")),
      ...(/The board, identity and the rest are ([^.]*)\./.exec(prose)?.[1]?.match(/\d{3}/g) ?? []),
    ];
    const notStanding = named.filter((number) => recordByNumber.get(number)?.status !== "accepted");

    expect(named.length).toBeGreaterThan(10);
    expect(notStanding).toEqual([]);
  });
});
