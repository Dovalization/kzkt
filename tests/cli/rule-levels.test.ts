import {
  ConfigError,
  DEFAULT_CONFIG,
  parseConfig,
  readIgnoredRules,
  readRuleLevels,
  REASONS_TO_STAY_ON,
} from "kzkt/cli/config";
import { RULES } from "kzkt/registry/loader";
import { RENAMED_RULE_IDS, RETIRED_RULE_IDS } from "kzkt/registry/renamed-rule-ids";
import { describe, expect, it } from "vitest";

/** The `rules` map of `kzkt.config.yaml`: a level for a rule, in each design of the repository. */

const read = (text: string): ReturnType<typeof readRuleLevels> => readRuleLevels(parseConfig(text));

const currentIds = new Set(RULES.map((rule) => rule.id));
const [renamed] = Object.entries(RENAMED_RULE_IDS).filter(([, newId]) => currentIds.has(newId));
const [oldId = "", newId = ""] = renamed ?? [];
const [retiredId = ""] = RETIRED_RULE_IDS;

describe("the levels of kzkt.config.yaml", () => {
  it("has an old id and a retired id to test with", () => {
    expect(oldId).not.toBe("");
    expect(currentIds.has(newId)).toBe(true);
    expect(retiredId).not.toBe("");
  });

  it("states a level for each rule that it names, in the words that check prints", () => {
    const { levels, notices } = read(
      "rules:\n  retry.without-timeout: error\n  scale.little-capacity-left: warn\n  capacity.at-limit: note\n",
    );

    expect([...levels]).toEqual([
      ["retry.without-timeout", "error"],
      ["scale.little-capacity-left", "warn"],
      ["capacity.at-limit", "info"],
    ]);
    expect(notices).toEqual([]);
  });

  it("states nothing where the file has no map", () => {
    expect(read("failOn: warn\n").levels.size).toBe(0);
  });

  it("has no level that hides an issue", () => {
    expect(() => read("rules:\n  retry.storm: off\n")).toThrow(ConfigError);
    expect(() => read("rules:\n  retry.storm: off\n")).toThrow(
      "`rules.retry.storm`: `off` is not `error`, `warn` or `note`. `note` reports and never blocks",
    );
  });

  describe("an id that no rule has", () => {
    it("is refused with the id that is near it, in `rules` and in `ignore`", () => {
      expect(() => read("rules:\n  retry.strom: warn\n")).toThrow(
        "kzkt.config.yaml names `retry.strom` in `rules`, which no rule declares. Did you mean `retry.storm`?",
      );
      expect(() => read("ignore: [retry.stormy, capacity.at-limt]\n")).toThrow(
        "kzkt.config.yaml ignores `retry.stormy`, `capacity.at-limt`, which no rule declares. Did you mean `retry.storm` and `capacity.at-limit`?",
      );
    });

    it("is refused with no other id where each one is far from it", () => {
      expect(() => read("rules:\n  billing.overdue: warn\n")).toThrow(
        /names `billing\.overdue` in `rules`, which no rule declares$/,
      );
      expect(() => read("ignore: [billing.overdue]\n")).toThrow(
        /ignores `billing\.overdue`, which no rule declares$/,
      );
    });
  });

  it("takes the level of an issue of the solver or of the file that can be switched off", () => {
    expect([...read("rules:\n  file.unread-key: warn\n").levels]).toEqual([
      ["file.unread-key", "warn"],
    ]);
  });

  describe("an old id", () => {
    it("is the rule that it is now, and the file hears the new name", () => {
      const { levels, notices } = read(`rules:\n  ${oldId}: warn\n`);

      expect([...levels]).toEqual([[newId, "warn"]]);
      expect(notices).toEqual([`\`${oldId}\` is now \`${newId}\`. Change the name in the file.`]);
    });

    it("states nothing for a rule that is gone, and says so", () => {
      const { levels, notices } = read(`rules:\n  ${retiredId}: warn\n`);

      expect(levels.size).toBe(0);
      expect(notices).toEqual([`\`${retiredId}\` is no longer a rule. Remove it from the file.`]);
    });

    it("is refused beside the name of today, because one rule has one level", () => {
      expect(() => read(`rules:\n  ${oldId}: warn\n  ${newId}: error\n`)).toThrow(
        `kzkt.config.yaml names \`${newId}\` twice in \`rules\``,
      );
    });
  });

  describe("a rule that `ignore` names too", () => {
    it("is refused, because the two say different things", () => {
      expect(() => read("ignore: [retry.storm]\nrules:\n  retry.storm: warn\n")).toThrow(
        "kzkt.config.yaml names `retry.storm` in `ignore` and in `rules`, and `ignore` means `note`. Keep one of the two.",
      );
    });

    it("is refused under an old id too", () => {
      expect(() => read(`ignore: [${oldId}]\nrules:\n  ${newId}: warn\n`)).toThrow(
        `kzkt.config.yaml names \`${newId}\` in \`ignore\` and in \`rules\`, and`,
      );
    });
  });

  describe.each(Object.entries(REASONS_TO_STAY_ON))(
    "%s, which cannot be switched off",
    (ruleId, reason) => {
      it("takes its own level", () => {
        expect([...read(`rules:\n  ${ruleId}: error\n`).levels]).toEqual([[ruleId, "error"]]);
      });

      it.each(["warn", "note"])("takes no %s, and says the lowest level that it takes", (level) => {
        expect(() => read(`rules:\n  ${ruleId}: ${level}\n`)).toThrow(
          `kzkt.config.yaml: "${ruleId}" cannot go below \`error\`: ${reason}. Set \`error\`, or remove the line.`,
        );
      });
    },
  );

  it("leaves `ignore` and the default of `failOn` as they are", () => {
    const config = parseConfig("ignore: [retry.storm]\nrules:\n  capacity.at-limit: warn\n");

    expect([...readIgnoredRules(config).ruleIds]).toEqual(["retry.storm"]);
    expect(config.failOn).toBeUndefined();
    expect(DEFAULT_CONFIG.failOn).toBe("error");
  });
});
