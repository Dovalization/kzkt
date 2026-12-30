import { readRuleConfig } from "kzkt/cli/config";
import { resolveIgnoredRules } from "kzkt/cli/ignored-rules";
import { RULES } from "kzkt/registry/loader";
import { RENAMED_RULE_IDS, RETIRED_RULE_IDS } from "kzkt/registry/renamed-rule-ids";
import { describe, expect, it } from "vitest";

const current = new Set(["retry.storm", "datastore.hot-shard"]);
const renamed = { "datastore.hot-partition": "datastore.hot-shard" };
const retired = new Set(["spof.replicas-share-deployment"]);

describe("resolveIgnoredRules", () => {
  it("keeps the id of a rule as it is", () => {
    const resolved = resolveIgnoredRules(["retry.storm"], current, renamed, retired);

    expect([...resolved.ruleIds]).toEqual(["retry.storm"]);
    expect(resolved.notices).toEqual([]);
    expect(resolved.unknownIds).toEqual([]);
  });

  it("reads an old id as the new id, and says so once for each old id", () => {
    const resolved = resolveIgnoredRules(
      ["datastore.hot-partition", "datastore.hot-partition"],
      current,
      renamed,
      retired,
    );

    expect([...resolved.ruleIds]).toEqual(["datastore.hot-shard"]);
    expect(resolved.notices).toEqual([
      "`datastore.hot-partition` is now `datastore.hot-shard`. Change the name in the file.",
    ]);
  });

  it("reports an id that no rule has, and none ever had", () => {
    const resolved = resolveIgnoredRules(
      ["retry.stormy", "retry.storm"],
      current,
      renamed,
      retired,
    );

    expect(resolved.unknownIds).toEqual(["retry.stormy"]);
    expect([...resolved.ruleIds]).toEqual(["retry.storm"]);
  });

  it("takes a rule that is gone, and says so", () => {
    const resolved = resolveIgnoredRules(
      ["spof.replicas-share-deployment"],
      current,
      renamed,
      retired,
    );

    expect(resolved.unknownIds).toEqual([]);
    expect(resolved.notices).toEqual([
      "`spof.replicas-share-deployment` is no longer a rule. Remove it from the file.",
    ]);
  });

  it("does not take a row whose new id is not a rule", () => {
    const resolved = resolveIgnoredRules(
      ["old.id"],
      current,
      { "old.id": "no.such-rule" },
      retired,
    );

    expect(resolved.unknownIds).toEqual(["old.id"]);
    expect(resolved.notices).toEqual([]);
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

/**
 * Each id that a rule has had. A new rule adds its id, and the line stays when the rule goes,
 * because a `kzkt.config.yaml` in the wild can still hold it.
 */
const EVERY_RULE_ID = [
  "async.silent-loss",
  "breaker.would-be-tripping",
  "cache.is-the-store",
  "cache.on-write-path",
  "cache.single-instance",
  "call.many-calls-add-up",
  "call.without-timeout",
  "capacity.at-limit",
  "capacity.no-replicas",
  "circuit-breaker.open",
  "circuit-breaker.would-be-tripping",
  "datastore.hot-partition",
  "datastore.hot-shard",
  "datastore.too-small-without-its-cache",
  "datastore.writes-fill-every-replica",
  "fan-out.into-loaded-dependency",
  "fanout.into-loaded-dependency",
  "network.cross-zone-sync-call",
  "network.timeout-inside-the-round-trip",
  "node.fails-by-its-own-error-rate",
  "ownership.crosses-into-datastore",
  "queue.consumer-cannot-keep-up",
  "queue.no-consumer",
  "realtime.held-connection-sync",
  "retry.into-rate-limit",
  "retry.storm",
  "retry.storm-can-start",
  "retry.without-timeout",
  "scale.autoscaler-at-ceiling",
  "scale.autoscaler-at-max-replicas",
  "scale.fixed-fleet-saturated",
  "scale.little-capacity-left",
  "service.blocked-not-busy",
  "service.thread-pool-full",
  "service.thread-pool-full-near-capacity",
  "service.thread-pool-full-utilisation-low",
  "solve.retry-storm",
  "spof.replicas-share-deployment",
  "spof.single-instance-store",
  "sync.no-timeout-into-saturated",
  "sync.without-timeout-into-saturated",
  "timeout.close-to-the-response-time",
  "timeout.shorter-than-the-response-time",
  "traffic.same-call-twice",
  "traffic.shares-over-100",
];

describe("an ignore list from an earlier version", () => {
  const ruleIds = new Set(RULES.map((rule) => rule.id));

  it("names no id that this build refuses", () => {
    const resolved = resolveIgnoredRules(
      EVERY_RULE_ID,
      ruleIds,
      RENAMED_RULE_IDS,
      RETIRED_RULE_IDS,
    );

    expect(resolved.unknownIds).toEqual([]);
  });

  it("finds each rule of this build in the list of ids", () => {
    expect([...ruleIds].filter((id) => !EVERY_RULE_ID.includes(id))).toEqual([]);
  });
});

describe("readRuleConfig", () => {
  it("gives the rules and the notices of a file that it can take", () => {
    const reading = readRuleConfig("ignore:\n  - service.blocked-not-busy\n");

    expect(reading).toEqual({
      kind: "read",
      ruleIds: new Set(["service.thread-pool-full"]),
      levels: new Map(),
      notices: [
        "`service.blocked-not-busy` is now `service.thread-pool-full`. Change the name in the file.",
      ],
    });
  });

  it("gives the level of each rule in `rules`, with `note` as the level of a note", () => {
    const reading = readRuleConfig(
      "ignore:\n  - retry.without-timeout\nrules:\n  call.without-timeout: error\n  retry.storm-can-start: note\n",
    );

    expect(reading).toEqual({
      kind: "read",
      ruleIds: new Set(["retry.without-timeout"]),
      levels: new Map([
        ["call.without-timeout", "error"],
        ["retry.storm-can-start", "info"],
      ]),
      notices: [],
    });
  });

  it("reads an old id in `rules` as its new id, and says so after the notices of `ignore`", () => {
    const reading = readRuleConfig(
      "ignore:\n  - datastore.hot-partition\nrules:\n  service.blocked-not-busy: error\n",
    );

    expect(reading).toMatchObject({
      kind: "read",
      levels: new Map([["service.thread-pool-full", "error"]]),
      notices: [
        "`datastore.hot-partition` is now `datastore.hot-shard`. Change the name in the file.",
        "`service.blocked-not-busy` is now `service.thread-pool-full`. Change the name in the file.",
      ],
    });
  });

  it.each([
    ["an id that no rule has", "ignore:\n  - retry.stormy\n", "which no rule declares"],
    ["an issue that stays on", "ignore:\n  - solve.oscillates\n", "cannot be switched off"],
    ["a key that nothing reads", "ignored: []\n", "which this build does not read"],
    ["a value of the wrong kind", "ignore: retry.storm\n", "`ignore`: "],
    ["text that is not YAML", "ignore:\n  - a\n b: [\n", "kzkt.config.yaml: "],
    [
      "a level that is none",
      "rules:\n  call.without-timeout: off\n",
      "is not `error`, `warn` or `note`",
    ],
    ["a level for an id that no rule has", "rules:\n  retry.stormy: error\n", "Did you mean"],
    [
      "a rule in `ignore` and in `rules`",
      "ignore:\n  - call.without-timeout\nrules:\n  call.without-timeout: error\n",
      "Keep one of the two.",
    ],
  ])("refuses %s, in one line", (_what, text, words) => {
    const reading = readRuleConfig(text);

    expect(reading.kind).toBe("refused");
    if (reading.kind !== "refused") return;
    expect(reading.reason).toContain(words);
    expect(reading.reason).not.toContain("\n");
  });
});
