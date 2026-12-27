import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { withSlipValue } from "kzkt/design/format/slips";
import { parseDesignText } from "kzkt/design/format/text";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  buildSlipMessage,
  buildSlipRepair,
  buildSlipRow,
  formatSlipLine,
  isSlipOpen,
} from "@/components/canvas/slip-repair";

const TEXT = readFileSync("designs-template/shop.design.yaml", "utf8").replace(
  "title: A small shop\n",
  "title: A small shop\nignore:\n  - rule: retry.storm\n    at: api-nowhere\n",
);

const read = () => {
  const { document, slips } = parseDesignText(TEXT);
  const workload = toWorkload(document);
  const [slip] = slips;
  if (workload === undefined || slip === undefined) throw new Error("The file has one note.");
  return { board: { design: fromDesignDocument(document), workload }, slip };
};

describe("the note of an ignored place that the design lacks", () => {
  it("says so, and does not say that the line goes", () => {
    const { board, slip } = read();

    expect(buildSlipRow(slip, board)).toEqual({
      title: "An ignored place is not in the design",
      description: "ignore names api-nowhere, which is no node and no edge of this design.",
      repairLabel: undefined,
    });
  });

  it("stays while the design holds the entry, also after a change", () => {
    const { board, slip } = read();
    const changed = { ...board, design: { ...board.design, title: "Renamed" } };
    const { ignore: _removed, ...without } = board.design;

    expect(isSlipOpen(slip, changed, board)).toBe(true);
    expect(isSlipOpen(slip, { ...board, design: without }, board)).toBe(false);
  });
});

describe("the note of an entry that switches nothing off", () => {
  it("says so, offers no repair, and writes no value into the list", () => {
    const { document, slips } = parseDesignText(TEXT.replace("    at:", "    att:"));
    const workload = toWorkload(document);
    const [slip] = slips;
    if (workload === undefined || slip === undefined) throw new Error("The file has one note.");
    const board = { design: fromDesignDocument(document), workload };

    expect(buildSlipRow(slip, board)).toMatchObject({
      title: "An ignore entry switches nothing off",
      repairLabel: undefined,
    });
    expect(buildSlipRepair(slip, board)).toBeUndefined();
    expect(withSlipValue(TEXT, { ...slip, nearestName: "at" })).toBeUndefined();
  });
});

describe("two entries that switch nothing off", () => {
  const two = TEXT.replace(
    /ignore:\n(?: {2}.*\n)+/,
    "ignore:\n  - rule: retry.storm\n    att: api\n  - rule: cache.is-the-store\n    reason: ours\n",
  );

  it("are counted as lines that the next change removes, each with what was written", () => {
    const { document, slips } = parseDesignText(two);
    const workload = toWorkload(document);
    if (workload === undefined) throw new Error("The template has a workload.");
    const board = { design: fromDesignDocument(document), workload };

    expect(buildSlipMessage(slips, board).description).toBe(
      "2 lines of it have no effect. Your next change removes them.",
    );
    expect(slips.map(formatSlipLine)).toEqual([
      "rule: retry.storm, att: api",
      "rule: cache.is-the-store, reason: ours",
    ]);
  });
});
