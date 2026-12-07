import { describe, expect, it } from "vitest";

import { readErrorTable, testRegimesOf } from "./error-table";
import { REGIMES } from "./regimes";

/** `docs/reference/MODEL.md` §2.3: the formula's error at the parallelism the registry declares. */
const STATED_P50_ERROR_PERCENT = 8;
const STATED_P99_ERROR_PERCENT = 24;

describe("the event simulation, on the control: one app server at 50%, 80% and 90% of its rate", () => {
  testRegimesOf("control");

  it("holds the error of the control within the error that MODEL.md §2.3 states", () => {
    const table = readErrorTable();
    const controlRows = REGIMES.filter((regime) => regime.subject === "control").map((regime) =>
      table.get(regime.name),
    );

    expect(controlRows).toHaveLength(3);
    controlRows.forEach((row) => {
      expect(Math.abs(row?.p50Percent ?? Infinity)).toBeLessThanOrEqual(STATED_P50_ERROR_PERCENT);
      expect(Math.abs(row?.p99Percent ?? Infinity)).toBeLessThanOrEqual(STATED_P99_ERROR_PERCENT);
    });
  });
});
