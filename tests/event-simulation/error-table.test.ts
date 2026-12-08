import { describe, expect, it } from "vitest";

import { errorRowNamesOf } from "./error-rows";
import {
  ERROR_TABLE_HEADING,
  readErrorTable,
  readModelSection,
  readTableRows,
  TOLERANCE,
} from "./error-table";
import { REGIME_SUBJECTS, REGIMES } from "./regimes";

const LIMITATIONS_HEADING = "## 7. Limitations, all in one place";
const LIMITATION_COUNT = 22;
/** A status that starts with this names rows of the error table. */
const ERROR_TABLE_REFERENCE = "§9";

describe("the error table in MODEL.md §9", () => {
  it("has one row for each way each design states its calls, and no other", () => {
    const expectedNames = REGIMES.flatMap(errorRowNamesOf).sort();
    const statedNames = [...readErrorTable().keys()].sort();

    expect(statedNames).toEqual(expectedNames);
  });

  it("gives each subject at least one design, so each test file runs something", () => {
    const subjectsInUse = new Set(REGIMES.map((regime) => regime.subject));

    expect([...subjectsInUse].sort()).toEqual([...REGIME_SUBJECTS].sort());
  });

  it("states the tolerance that the test uses", () => {
    const sentence = `The tolerance is ${String(TOLERANCE.answeredPercent)} points for the answered rate, ${String(TOLERANCE.errorPoints)} for the errors, ${String(TOLERANCE.p50Percent)} for the p50 and ${String(TOLERANCE.p99Percent)} for the p99.`;
    const sectionOnOneLine = readModelSection(ERROR_TABLE_HEADING).replace(/\s+/g, " ");

    expect(sectionOnOneLine).toContain(sentence);
  });

  it("is where each limitation of §7 that it measures points", () => {
    const limitationRows = readTableRows(readModelSection(LIMITATIONS_HEADING)).slice(1);
    const designNames = new Set(readErrorTable().keys());
    const measuredBy = limitationRows.map((cells) => cells.at(-1) ?? "");
    const namedDesigns = measuredBy
      .filter((cell) => cell.startsWith(ERROR_TABLE_REFERENCE))
      .flatMap((cell) => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? ""));

    expect(limitationRows).toHaveLength(LIMITATION_COUNT);
    expect(measuredBy.filter((cell) => cell === "")).toEqual([]);
    expect(namedDesigns.length).toBeGreaterThan(0);
    expect(namedDesigns.filter((name) => !designNames.has(name))).toEqual([]);
  });
});
