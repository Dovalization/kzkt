import { COMPONENT_REGISTRY, SCENARIOS } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { LABEL_WIDTH } from "@/board/node-geometry";
import { buildNodeLabelLines } from "@/board/node-label-fit";

/** The advance of the board's bold monospace face at 13 pixels, as measured on the board. */
const ADVANCE_PIXELS = 9.1;

const measureWidth = (text: string): number => text.length * ADVANCE_PIXELS;

const breakLabel = (label: string): string[] =>
  buildNodeLabelLines(label, measureWidth, LABEL_WIDTH);

const shippedNames: string[] = [
  ...[...COMPONENT_REGISTRY.values()].map((component) => component.title),
  ...[...SCENARIOS.values()].flatMap((scenario) =>
    (scenario.starter?.nodes ?? []).map(
      (node) => node.label ?? COMPONENT_REGISTRY.get(node.componentId)?.title ?? node.id,
    ),
  ),
];

describe("buildNodeLabelLines", () => {
  it("keeps a name that fits on one line", () => {
    expect(breakLabel("Order records")).toEqual(["Order records"]);
  });

  it("breaks a long name at a space", () => {
    expect(breakLabel("Materialised timelines")).toEqual(["Materialised", "timelines"]);
  });

  it("breaks where the two lines are nearest in width", () => {
    expect(breakLabel("Key-value store sidecar proxy")).toEqual([
      "Key-value store",
      "sidecar proxy",
    ]);
  });

  it("cuts a single word that is longer than a line in the middle, and keeps its start and its end", () => {
    const lines = breakLabel("Supercalifragilisticexpialidocious");

    expect(lines).toEqual(["Supercali…idocious"]);
    expect(measureWidth(lines.join(""))).toBeLessThanOrEqual(LABEL_WIDTH);
  });

  it("cuts the line that is still too wide after the break, and no other", () => {
    expect(breakLabel("Fan-out workers for the whole region")).toEqual([
      "Fan-out w…kers for",
      "the whole region",
    ]);
  });

  it.each([
    ["recommendation-engine-worker", ["recommendation-", "engine-worker"]],
    ["payment_reconciliation_job", ["payment_", "reconciliation_job"]],
    ["eu.orders.fulfilment", ["eu.orders.", "fulfilment"]],
  ])("breaks %s after a mark that joins its words, and keeps the mark", (name, lines) => {
    expect(breakLabel(name)).toEqual(lines);
  });

  it("does not break after a mark that joins nothing", () => {
    expect(breakLabel("Supercalifragilisticexpialidocious -")).toEqual(["Supercali…idocious", "-"]);
  });

  it("never gives more than two lines", () => {
    const lines = breakLabel("One two three four five six seven eight nine ten eleven twelve");

    expect(lines).toHaveLength(2);
    lines.forEach((line) => {
      expect(measureWidth(line)).toBeLessThanOrEqual(LABEL_WIDTH);
    });
  });
});

describe("every name the registry and the starters ship", () => {
  it("has names to check", () => {
    expect(shippedNames.length).toBeGreaterThan(30);
  });

  it.each(shippedNames)("%s fits in two lines with nothing cut", (name) => {
    const lines = breakLabel(name);

    expect(lines.length).toBeLessThanOrEqual(2);
    expect(lines.join(" ")).toBe(name);
    lines.forEach((line) => {
      expect(measureWidth(line)).toBeLessThanOrEqual(LABEL_WIDTH);
    });
  });

  it("breaks its longest name onto two lines", () => {
    const longest = [...shippedNames].sort((left, right) => right.length - left.length)[0] ?? "";

    expect(longest).toBe("Materialised timelines");
    expect(breakLabel(longest)).toHaveLength(2);
  });
});
