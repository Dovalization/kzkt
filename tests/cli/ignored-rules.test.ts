import { resolveIgnoredRules } from "kzkt/cli/ignored-rules";
import { RULES } from "kzkt/registry/loader";
import { RENAMED_RULE_IDS } from "kzkt/registry/renamed-rule-ids";
import { describe, expect, it } from "vitest";

const current = new Set(["retry.storm", "datastore.hot-shard"]);
const renamed = { "datastore.hot-partition": "datastore.hot-shard" };

describe("resolveIgnoredRules", () => {
  it("keeps the id of a rule as it is", () => {
    const resolved = resolveIgnoredRules(["retry.storm"], current, renamed);

    expect([...resolved.ruleIds]).toEqual(["retry.storm"]);
    expect(resolved.renameNotices).toEqual([]);
    expect(resolved.unknownIds).toEqual([]);
  });

  it("reads an old id as the new id, and says so once for each old id", () => {
    const resolved = resolveIgnoredRules(
      ["datastore.hot-partition", "datastore.hot-partition"],
      current,
      renamed,
    );

    expect([...resolved.ruleIds]).toEqual(["datastore.hot-shard"]);
    expect(resolved.renameNotices).toEqual([
      "`datastore.hot-partition` is now `datastore.hot-shard`. Change the name in the file.",
    ]);
  });

  it("reports an id that no rule has, and none ever had", () => {
    const resolved = resolveIgnoredRules(["retry.stormy", "retry.storm"], current, renamed);

    expect(resolved.unknownIds).toEqual(["retry.stormy"]);
    expect([...resolved.ruleIds]).toEqual(["retry.storm"]);
  });

  it("does not take a row whose new id is not a rule", () => {
    const resolved = resolveIgnoredRules(["old.id"], current, { "old.id": "no.such-rule" });

    expect(resolved.unknownIds).toEqual(["old.id"]);
    expect(resolved.renameNotices).toEqual([]);
  });
});

describe("RENAMED_RULE_IDS", () => {
  const ruleIds = new Set(RULES.map((rule) => rule.id));

  it("maps each old id to a rule that exists now", () => {
    for (const [oldId, newId] of Object.entries(RENAMED_RULE_IDS)) {
      expect(ruleIds.has(newId), `${oldId} -> ${newId}`).toBe(true);
    }
  });

  it("holds no old id that is also the id of a rule", () => {
    for (const oldId of Object.keys(RENAMED_RULE_IDS)) {
      expect(ruleIds.has(oldId), oldId).toBe(false);
    }
  });
});
