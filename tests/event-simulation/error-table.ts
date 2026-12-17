import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { ERROR_FIGURES, measureErrorRows } from "./error-rows";
import { REGIMES } from "./regimes";
import { EVENT_SIMULATION_SEED } from "./simulate";

import type { ErrorFigure, ErrorRow } from "./error-rows";
import type { RegimeSubject } from "./regimes";

/**
 * `docs/reference/MODEL.md` §9 is the only copy of the error table, so the
 * test reads it from there. A solver change that moves a figure by more than
 * its tolerance fails here until the row changes with a sign-off.
 */

const MODEL_PATH = fileURLToPath(new URL("../../docs/reference/MODEL.md", import.meta.url));
export const ERROR_TABLE_HEADING = "## 9. What the event simulation measures";
const NOT_COMPARABLE = "—";
/**
 * The slowest designs take a median of 16 to 21 s on a loaded machine, so the limit is about three
 * times the median. A new design should run under 30 s. The rest, to 60 s, is headroom for a loaded
 * machine.
 */
const DESIGN_TIMEOUT_MS = 60_000;

/**
 * The largest spread over five seeds, with half a step of the table's
 * rounding, rounded up. `MODEL.md` §9 states the same figures.
 */
export const TOLERANCE: Record<ErrorFigure, number> = {
  answeredPercent: 4,
  errorPoints: 0.5,
  p50Percent: 2,
  p99Percent: 5,
};

const toFigure = (cell: string, rowName: string): number | undefined => {
  if (cell === NOT_COMPARABLE) return undefined;
  const value = Number(cell.replace("−", "-").replace("%", "").replace("+", ""));
  if (Number.isNaN(value)) throw new Error(`MODEL.md §9, ${rowName}: "${cell}" is not a figure`);
  return value;
};

/** The text of `MODEL.md` from a heading to the next section. */
export const readModelSection = (heading: string): string => {
  const model = readFileSync(MODEL_PATH, "utf8");
  const sectionStart = model.indexOf(heading);
  if (sectionStart === -1) throw new Error(`MODEL.md has no "${heading}"`);
  const nextSection = model.indexOf("\n## ", sectionStart + heading.length);
  return model.slice(sectionStart, nextSection === -1 ? undefined : nextSection);
};

/** The cells of each body row of the markdown tables in a text. */
export const readTableRows = (text: string): string[][] =>
  text
    .split("\n")
    .filter((line) => line.startsWith("| ") && !line.startsWith("| ---"))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );

/** The rows of the table under `ERROR_TABLE_HEADING`, by the name of the design. */
export const readErrorTable = (): ReadonlyMap<string, ErrorRow> => {
  const designRows = readTableRows(readModelSection(ERROR_TABLE_HEADING)).filter((cells) =>
    cells[0]?.startsWith("`"),
  );

  return new Map(
    designRows.map((cells) => {
      const [nameCell = "", , answered = "", errors = "", p50 = "", p99 = ""] = cells;
      const design = nameCell.replaceAll("`", "");
      return [
        design,
        {
          design,
          answeredPercent: toFigure(answered, design),
          errorPoints: toFigure(errors, design),
          p50Percent: toFigure(p50, design),
          p99Percent: toFigure(p99, design),
        },
      ];
    }),
  );
};

const expectFigureToMatch = (measured: ErrorRow, stated: ErrorRow, figure: ErrorFigure): void => {
  const measuredValue = measured[figure];
  const statedValue = stated[figure];
  const label = `${measured.design}, ${figure}: measured ${String(measuredValue?.toFixed(2))}, MODEL.md states ${String(statedValue)}`;
  if (statedValue === undefined || measuredValue === undefined) {
    expect(measuredValue, label).toBe(statedValue);
    return;
  }
  expect(Math.abs(measuredValue - statedValue), label).toBeLessThanOrEqual(TOLERANCE[figure]);
};

/** One test for each design of a subject: its measured error matches its rows in the table. */
export const testRegimesOf = (subject: RegimeSubject): void => {
  REGIMES.filter((regime) => regime.subject === subject).forEach((regime) => {
    it(
      `${regime.name} matches its rows in MODEL.md §9`,
      () => {
        const table = readErrorTable();
        measureErrorRows(regime, EVENT_SIMULATION_SEED).forEach((measured) => {
          const stated = table.get(measured.design);
          if (!stated) throw new Error(`MODEL.md §9 has no row for ${measured.design}`);
          ERROR_FIGURES.forEach((figure) => expectFigureToMatch(measured, stated, figure));
        });
      },
      DESIGN_TIMEOUT_MS,
    );
  });
};
