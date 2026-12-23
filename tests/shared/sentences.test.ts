import { describe, expect, it } from "vitest";

import { splitFirstSentence } from "@/shared/lib/sentences";

describe("splitFirstSentence", () => {
  it("keeps a text of one sentence whole, with nothing after it", () => {
    expect(splitFirstSentence("Replicas spread its reads.")).toEqual({
      first: "Replicas spread its reads.",
      rest: "",
    });
  });

  it("splits after the first sentence", () => {
    expect(splitFirstSentence("A cache holds hot keys. It does not help writes.")).toEqual({
      first: "A cache holds hot keys.",
      rest: "It does not help writes.",
    });
  });

  it("does not split inside a decimal", () => {
    expect(
      splitFirstSentence("Never more than 1.1× what it would with none. Ten means so."),
    ).toEqual({
      first: "Never more than 1.1× what it would with none.",
      rest: "Ten means so.",
    });
    expect(splitFirstSentence("Holds to 2.75× and then gives way.").rest).toBe("");
  });

  it("does not split after an abbreviation", () => {
    expect(splitFirstSentence("Some stores, e.g. Redis, shed early. Others queue.")).toEqual({
      first: "Some stores, e.g. Redis, shed early.",
      rest: "Others queue.",
    });
    expect(splitFirstSentence("A cache vs. a store. Pick one.").first).toBe("A cache vs. a store.");
    expect(splitFirstSentence("That is, i.e. Two. Then three.").first).toBe("That is, i.e. Two.");
  });

  it("does not split before a lower-case word", () => {
    expect(splitFirstSentence("Version 2. and later builds differ.").rest).toBe("");
  });

  it("keeps a closing quote or bracket with its sentence", () => {
    expect(splitFirstSentence('It says "stop." Then it stops.')).toEqual({
      first: 'It says "stop."',
      rest: "Then it stops.",
    });
    expect(splitFirstSentence("It stops (always.) Then it starts.").first).toBe(
      "It stops (always.)",
    );
  });

  it("splits at a question mark and an exclamation mark", () => {
    expect(splitFirstSentence("Why? Because.").first).toBe("Why?");
    expect(splitFirstSentence("Stop! Now.").first).toBe("Stop!");
  });

  it("starts the next sentence at a digit", () => {
    expect(splitFirstSentence("It waits. 10 means never.").rest).toBe("10 means never.");
  });

  it("splits at the first newline, keeping two sentences before it together", () => {
    expect(splitFirstSentence("A read cache. Use it in front.\nIt keeps data in memory.")).toEqual({
      first: "A read cache. Use it in front.",
      rest: "It keeps data in memory.",
    });
  });

  it("does not cut a first paragraph at a decimal or an abbreviation", () => {
    expect(splitFirstSentence("Holds 2.75× more, e.g. Redis. Then stops.\nLater.").first).toBe(
      "Holds 2.75× more, e.g. Redis. Then stops.",
    );
  });

  it("trims the text and returns an empty first sentence for an empty one", () => {
    expect(splitFirstSentence("  One. Two.  ").first).toBe("One.");
    expect(splitFirstSentence("")).toEqual({ first: "", rest: "" });
  });
});
