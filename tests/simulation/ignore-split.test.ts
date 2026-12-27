import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, RULES } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings, collectSplitFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solveWithRetryStorm } from "kzkt/simulation/solver";
import { solveKey } from "kzkt/simulation/solver/solve-key";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { IgnoreEntry } from "kzkt/design/design";

/** The template with no timeout: each of its calls has one issue, the same rule on each. */
const NO_TIMEOUTS = readFileSync("designs-template/shop.design.yaml", "utf8").replaceAll(
  /^ {4}timeoutMs: \d+\n/gm,
  "",
);
/** At this traffic the database refuses, and the nodes above it fail because of it. */
const BUSY = NO_TIMEOUTS.replace("rps: 400", "rps: 9000");

const contextOf = (text: string) => {
  const { document } = parseDesignText(text);
  const design = fromDesignDocument(document);
  const workload = toWorkload(document);
  if (workload === undefined) throw new Error("The template has a workload.");
  const solution = solveWithRetryStorm(
    { design, workload, registryVersion: "test" },
    { components: COMPONENT_REGISTRY },
  );
  return {
    design,
    workload,
    context: buildRuleContext(design, solution, COMPONENT_REGISTRY, workload),
  };
};

const RULE = "call.without-timeout";

const split = (text: string, ignore: readonly IgnoreEntry[]) =>
  collectSplitFindings(RULES, contextOf(text).context, ignore);

const subjectIds = (findings: { ruleId: string; subjects: { id: string }[] }[]) =>
  findings.find(({ ruleId }) => ruleId === RULE)?.subjects.map(({ id }) => id) ?? [];

describe("an issue with some places switched off", () => {
  const all = subjectIds(split(NO_TIMEOUTS, []).findings);
  const [first] = all;

  it("counts the places that are left, and keeps the others apart", () => {
    const { findings, ignored } = split(NO_TIMEOUTS, [{ rule: RULE, at: first ?? "" }]);

    expect(all.length).toBeGreaterThan(1);
    expect(subjectIds(findings)).toEqual(all.filter((id) => id !== first));
    expect(subjectIds(ignored)).toEqual([first]);
  });

  it("is not counted at all for a rule of the whole design", () => {
    const { findings, ignored } = split(NO_TIMEOUTS, [{ rule: RULE }]);

    expect(subjectIds(findings)).toEqual([]);
    expect(subjectIds(ignored)).toEqual(all);
  });

  it("takes nothing for a place that the rule does not name", () => {
    expect(split(NO_TIMEOUTS, [{ rule: RULE, at: "nowhere" }]).ignored).toEqual([]);
  });

  it("gives what collectFindings gives where nothing is switched off", () => {
    const { context } = contextOf(BUSY);

    expect(collectSplitFindings(RULES, context, []).findings).toEqual(
      collectFindings(RULES, context),
    );
  });

  it("names a node that fails under its cause, also where the cause is switched off", () => {
    const counted = split(BUSY, []).findings.filter(({ alsoFailing }) => alsoFailing);
    expect(counted.length).toBeGreaterThan(0);

    const { findings, ignored } = split(
      BUSY,
      counted.map(({ ruleId }) => ({ rule: ruleId })),
    );

    expect(ignored.flatMap(({ alsoFailing }) => alsoFailing ?? []).sort()).toEqual(
      counted.flatMap(({ alsoFailing }) => alsoFailing ?? []).sort(),
    );
    expect(findings.flatMap(({ alsoFailing }) => alsoFailing ?? [])).toEqual([]);
  });
});

describe("the key of a solve", () => {
  it("does not read what is switched off", () => {
    const { design, workload } = contextOf(NO_TIMEOUTS);
    const snapshot = { components: [] } as never;
    const keyOf = (ignore: IgnoreEntry[]) =>
      solveKey(
        { design: { ...design, ignore }, workload, registryVersion: "test" },
        snapshot,
        COMPONENT_REGISTRY,
      );

    expect(keyOf([{ rule: RULE }])).toBe(keyOf([]));
  });
});

/** A call that does not wait, into a node that is too small, beside a call that waits. */
const CALLED = `schema: kzkt/design@1
title: t
nodes:
  client:
    componentId: client
    replicas: 1
  api:
    componentId: app-server
    replicas: 30
  worker:
    componentId: app-server
    replicas: 1
edges:
  c-api:
    from: { nodeId: client }
    to: { nodeId: api }
    mode: sync
    fanout: 1
    timeoutMs: 2000
  api-worker:
    from: { nodeId: api }
    to: { nodeId: worker }
    mode: async
    fanout: 1
  client-worker:
    from: { nodeId: client }
    to: { nodeId: worker }
    mode: sync
    fanout: 1
    timeoutMs: 2000
workload:
  rps: 5000
  requestClasses:
    all:
      label: All
      entryNodeId: client
      traffic:
        share: 1
      kind: read
`;

describe("an ignored call", () => {
  const listPlaces = (findings: { ruleId: string; subjects: { id: string }[] }[]) =>
    findings.flatMap(({ ruleId, subjects }) => subjects.map(({ id }) => `${ruleId} ${id}`));

  it("covers only itself, so that what it had replaced on the called node comes back", () => {
    const before = listPlaces(split(CALLED, []).findings);
    const after = listPlaces(
      split(CALLED, [{ rule: "async.silent-loss", at: "api-worker" }]).findings,
    );

    expect(before).toContain("async.silent-loss api-worker");
    expect(before).not.toContain("scale.fixed-fleet-saturated worker");
    expect(after).not.toContain("async.silent-loss api-worker");
    expect(after).toContain("scale.fixed-fleet-saturated worker");
  });
});
