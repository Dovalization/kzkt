import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const TEMPLATE = readFileSync("designs-template/shop.design.yaml", "utf8");

const readDesign = (text: string) => {
  const parsed = parseDesignText(text);
  return {
    design: fromDesignDocument(parsed.document),
    workload: toWorkload(parsed.document),
    slips: parsed.slips,
  };
};

const write = (text: string) => {
  const { design, workload } = readDesign(text);
  return toDesignText(toDesignDocument(design, workload));
};

const withIgnore = (entries: string) =>
  TEMPLATE.replace("title: A small shop\n", `title: A small shop\nignore:\n${entries}`);

const BOTH_FORMS = `  - rule: call.without-timeout
    at: api-catalogue
  - cache.is-the-store
`;

describe("ignore, in a design file", () => {
  it("is read in both forms, sorted, with the whole design first", () => {
    expect(readDesign(withIgnore(BOTH_FORMS)).design.ignore).toEqual([
      { rule: "cache.is-the-store" },
      { rule: "call.without-timeout", at: "api-catalogue" },
    ]);
  });

  it("makes a writer declare version 2, and only then", () => {
    expect(write(TEMPLATE)).toMatch(/^schema: kzkt\/design@1\n/);
    expect(write(withIgnore(BOTH_FORMS))).toContain(
      "schema: kzkt/design@2\ntitle: A small shop\nignore:\n  - cache.is-the-store\n  - rule: call.without-timeout\n    at: api-catalogue\n",
    );
  });

  it("is written so that a second write gives the same bytes", () => {
    const once = write(withIgnore(BOTH_FORMS));

    expect(write(once)).toBe(once);
  });

  it("keeps no entry twice, and drops the places of a rule that is off everywhere", () => {
    const entries = `  - rule: call.without-timeout
    at: api-catalogue
  - call.without-timeout
  - rule: call.without-timeout
`;

    expect(readDesign(withIgnore(entries)).design.ignore).toEqual([
      { rule: "call.without-timeout" },
    ]);
  });

  it("writes no key for an empty list", () => {
    expect(write(TEMPLATE.replace("title: A small shop\n", "$&ignore: []\n"))).not.toContain(
      "ignore",
    );
  });

  it.each([
    ["a number", "  - 3\n"],
    ["a mapping with no rule", "  - at: api\n"],
    ["a place that is not a text", "  - rule: retry.storm\n    at: [api]\n"],
  ])("refuses an entry that is %s", (_what, entry) => {
    expect(() => parseDesignText(withIgnore(entry))).toThrow(/ignore/);
  });

  it("names a key of an entry that nothing reads", () => {
    const { slips } = readDesign(
      withIgnore("  - rule: retry.storm\n    at: api-orders\n    reason: noisy\n"),
    );

    expect(slips.map(({ kind, written }) => [kind, written])).toEqual([["unread-key", "reason"]]);
  });

  it("names a place that the design does not have, and keeps the entry", () => {
    const text = withIgnore("  - rule: retry.storm\n    at: api-nowhere\n");
    const { design, slips } = readDesign(text);

    expect(slips.map(({ kind, written }) => [kind, written])).toEqual([
      ["unknown-place", "api-nowhere"],
    ]);
    expect(design.ignore).toEqual([{ rule: "retry.storm", at: "api-nowhere" }]);
  });
});
