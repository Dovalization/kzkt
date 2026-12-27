import { resolveDesignIgnores } from "kzkt/cli/design-ignores";
import { describe, expect, it } from "vitest";

describe("resolveDesignIgnores", () => {
  it("takes a rule, whole or at a place, and says nothing", () => {
    const ignore = [{ rule: "cache.is-the-store" }, { rule: "retry.storm", at: "api-orders" }];

    expect(resolveDesignIgnores(ignore)).toEqual({ entries: ignore, notes: [] });
  });

  it("takes an old id under its new name, and says so", () => {
    const { entries, notes } = resolveDesignIgnores([
      { rule: "service.blocked-not-busy", at: "api" },
    ]);

    expect(entries).toEqual([{ rule: "service.thread-pool-full", at: "api" }]);
    expect(notes.map(({ text }) => text)).toEqual([
      "`service.blocked-not-busy` is now `service.thread-pool-full`. Change the name in the file.",
    ]);
  });

  it.each([
    ["an id that no rule has", { rule: "retry.stormy" }, "which no rule declares"],
    ["a rule that is gone", { rule: "cache.single-instance" }, "is no longer a rule"],
    ["an issue that stays on", { rule: "solve.oscillates" }, "cannot be switched off"],
    [
      "one place of a fact on two calls",
      { rule: "traffic.same-call-twice", at: "a" },
      "takes no `at`",
    ],
  ])("says why it takes nothing for %s", (_what, entry, words) => {
    const { entries, notes } = resolveDesignIgnores([entry]);

    expect(entries).toEqual([]);
    expect(notes[0]?.text).toContain(words);
  });
});
