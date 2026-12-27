import { applyCommand } from "kzkt/design/commands";
import { resolveFix, resolveFixForFinding } from "kzkt/design/fix";
import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { evaluateRules } from "kzkt/simulation/rules/findings-pipeline";
import { solve, solveWithRetryStorm } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ChangeRule, Rule } from "kzkt/registry/rule";
import type { Finding, SolveInput, SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Tier 1a, Phase 12 step 1 — `resolveFix` against the four rules whose
 * clearing value is computable from their own `match`, nothing authored.
 * Tier 1b, Phase 12 step 2 — the two timeout rules, which read the caller
 * wait at 8× since ADR-049. The three capacity rules, `datastore.hot-shard`,
 * `circuit-breaker.would-be-tripping` and `retry.storm`, search with solves of
 * the whole design. `fix-capacity.test.ts` has the designs that a formula for
 * one node got wrong, and the reasons a search gives for no fix.
 *
 * Every case proves the same two things: the `Command`s `resolveFix` builds
 * match what the milestone doc specified, and applying them to the design
 * that tripped the rule actually clears it — not assumed from the `Command`
 * shape looking right, but checked by re-solving and re-evaluating the same
 * rule against the result.
 */

const COMPONENTS = buildComponentRegistry();
const RULES = buildRuleRegistry();

const ruleFor = (id: string): ChangeRule => {
  const rule = RULES.find((candidate) => candidate.id === id);
  if (!rule || !hasChangeFix(rule)) throw new Error(`fixture: no shipped rule "${id}" with a fix`);
  return rule;
};

/** A rule about a call into a saturated target, with the fix of `retry.without-timeout`. */
const buildSaturatedCallRule = (): ChangeRule => ({
  ...ruleFor("retry.without-timeout"),
  match: {
    kind: "edge",
    where: { edge: { mode: "sync", hasTimeout: false, to: { node: { status: "saturated" } } } },
  },
});

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

/** Applies every `Command` `resolveFix` returned for one subject, in order —
 *  two when replicas alone cannot clear a sharded store and `shards` moves
 *  too. */
/** A rule with the fix on the node that a call starts from. */
const buildSoloCacheRule = (): ChangeRule => ({
  ...ruleFor("retry.without-timeout"),
  id: "test.solo-cache",
  match: {
    kind: "edge",
    where: { edge: { from: { node: { archetype: "cache", replicas: { eq: 1 } } } } },
  },
  fix: { kind: "change", field: "from.replicas" },
});

const applyFix = (design: Design, commands: readonly Command[]): Design =>
  commands.reduce((current, command) => applyCommand(current, command).design, design);

/** The `SolveInput`/`SolveResult` pair every `resolveFix` call needs now —
 *  `input` only for `scaleOutSearch`'s own candidate re-solves, but every
 *  caller supplies it regardless, the same way `components` and `solution`
 *  became required for kinds that don't touch them either. */
const solveDesign = (
  design: Design,
  trafficFactor = 0,
): { input: SolveInput; solution: SolveResult } => {
  const input: SolveInput = {
    design,
    workload: buildDefaultWorkload(design.nodes[0]?.id ?? ""),
    registryVersion: "test",
    trafficFactor,
  };
  return { input, solution: solve(input, { components: COMPONENTS }) };
};

/** A store behind a client, at a stated rate and share of writes. */
const solveStore = (
  design: Design,
  rps: number,
  writeShare: number,
): { input: SolveInput; solution: SolveResult } => {
  const input: SolveInput = {
    design,
    workload: {
      rps,
      requestClasses: [
        {
          id: "reads",
          label: "Reads",
          entryNodeId: "client",
          kind: "read",
          traffic: { share: 1 - writeShare },
        },
        {
          id: "writes",
          label: "Writes",
          entryNodeId: "client",
          kind: "write",
          traffic: { share: writeShare },
        },
      ],
    },
    registryVersion: "test",
    trafficFactor: 1,
  };
  return { input, solution: solve(input, { components: COMPONENTS }) };
};

const hotStore = (keySkew: number): Design => ({
  title: "Hot key",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "db", componentId: "nosql-store", replicas: 4, params: { keySkew } },
  ],
  edges: [edge("client-db", "client", "db")],
});

/** The commands for the one subject `datastore.hot-shard` fires on, at a stated workload. */
const resolveHotShard = (
  design: Design,
  rps: number,
  writeShare: number,
): { commands: readonly Command[]; repairedFindings: Finding[] } => {
  const rule = ruleFor("datastore.hot-shard");
  const { input, solution } = solveStore(design, rps, writeShare);
  const [finding] = evaluateRules(
    [rule],
    buildRuleContext(design, solution, COMPONENTS, input.workload),
  );
  const [subject] = finding?.subjects ?? [];
  if (!subject) throw new Error("fixture: expected the hot store to fire");

  const commands = resolveFix(rule, subject, design, COMPONENTS, solution, input);
  const repaired = solveStore(applyFix(design, commands), rps, writeShare);
  return {
    commands,
    repairedFindings: evaluateRules(
      [rule],
      buildRuleContext(
        repaired.input.design,
        repaired.solution,
        COMPONENTS,
        repaired.input.workload,
      ),
    ),
  };
};

/** Findings for one rule against one design, at one traffic factor. */
const findingsAt = (rule: Rule, design: Design, trafficFactor = 0): Finding[] => {
  const { input, solution } = solveDesign(design, trafficFactor);
  return evaluateRules(
    [rule],
    buildRuleContext(design, solution, COMPONENTS, input.workload, trafficFactor),
  );
};

/**
 * 2,048 threads a replica, so the api's pool never fills. With its default 128
 * a full store holds the api's threads, the api sends the store less, and the
 * store is not the node that fails.
 */
const WIDE_POOL = { concurrency: 2048 };

describe("resolveFix", () => {
  it("spof.single-instance-store: bumps replicas to 2, the boundary past eq:1", () => {
    const rule = ruleFor("spof.single-instance-store");
    const design: Design = {
      title: "Solo store",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "nosql-store", replicas: 1 },
      ],
      edges: [edge("client-db", "client", "db")],
    };
    const { input, solution } = solveDesign(design);

    const [finding] = findingsAt(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      {
        op: "setReplicas",
        nodeId: "db",
        replicas: 2,
      },
    ]);

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );
    expect(findingsAt(rule, repaired)).toEqual([]);
  });

  it("bumps the replicas of the node that a call starts from, via from.replicas", () => {
    const rule = buildSoloCacheRule();
    const design: Design = {
      title: "Solo cache",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "cache", componentId: "cache", replicas: 1 },
        { id: "db", componentId: "nosql-store", replicas: 3 },
      ],
      edges: [edge("client-cache", "client", "cache"), edge("cache-db", "cache", "db")],
    };
    const { input, solution } = solveDesign(design);

    const [finding] = findingsAt(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");
    expect(subject).toEqual({ kind: "edge", id: "cache-db" });

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      {
        op: "setReplicas",
        nodeId: "cache",
        replicas: 2,
      },
    ]);

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );
    expect(findingsAt(rule, repaired)).toEqual([]);
  });

  it("fan-out.into-loaded-dependency: sets fanout to 1, the boundary past gt:1", () => {
    const rule = ruleFor("fan-out.into-loaded-dependency");
    const design: Design = {
      title: "Fan-out",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6 },
        { id: "db", componentId: "nosql-store", replicas: 1 },
      ],
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    };
    const { input, solution } = solveDesign(design, 8);

    const [finding] = findingsAt(rule, design, 8);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      {
        op: "patchEdge",
        edgeId: "api-db",
        patch: { fanout: 1 },
      },
    ]);

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );
    expect(findingsAt(rule, repaired, 8)).toEqual([]);
  });

  it("realtime.held-connection-sync: clears the awaited spelling, not just the sync one", () => {
    /*
     * The half a patch-shape assertion cannot reach. `toEqual` treats an
     * `undefined` property as absent, so `{ mode: "async" }` and
     * `{ mode: "async", awaited: undefined }` compare equal — and only one of
     * them clears this finding. Applying the fix is what tells them apart.
     *
     * It is also the case the rule used to miss entirely: `async` with
     * `awaited: true` put the session on the headline and fired nothing, which
     * is why the predicate asks about the caller's budget rather than the mode.
     */
    const rule = ruleFor("realtime.held-connection-sync");
    const design: Design = {
      title: "Held connection, awaited",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "rooms", componentId: "realtime-server", replicas: 1 },
      ],
      edges: [edge("client-rooms", "client", "rooms", { mode: "async", awaited: true })],
    };
    const { input, solution } = solveDesign(design);

    const [finding] = findingsAt(rule, design);
    if (!finding) throw new Error("fixture: an awaited held connection should fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );

    expect(findingsAt(rule, repaired)).toEqual([]);
    // Flipping the mode alone would leave this standing at `true`.
    expect(repaired.edges[0]?.awaited).toBeUndefined();
  });

  it("realtime.held-connection-sync: flips mode to async, taking the session off the budget", () => {
    const rule = ruleFor("realtime.held-connection-sync");
    const design: Design = {
      title: "Held connection",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "rooms", componentId: "realtime-server", replicas: 1 },
      ],
      edges: [edge("client-rooms", "client", "rooms")],
    };
    const { input, solution } = solveDesign(design);

    const [finding] = findingsAt(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      {
        op: "patchEdge",
        edgeId: "client-rooms",
        patch: { mode: "async", awaited: undefined },
      },
    ]);

    // The repair is what the rule is FOR, so the headline is asserted as well
    // as the finding clearing: drawn sync this design reports a p99 of about
    // fifteen minutes, which is the connection's whole lifetime charged to a
    // caller that was never waiting.
    expect(solution.system.p99).toBeGreaterThan(600_000);

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );
    expect(findingsAt(rule, repaired)).toEqual([]);
    expect(solveDesign(repaired).solution.system.p99).toBeLessThan(1_000);
  });

  it("retry.without-timeout: sets timeoutMs to four times the caller's p99 wait at 8×", () => {
    const rule = ruleFor("retry.without-timeout");
    const design: Design = {
      title: "Retries, no timeout",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        // app-server declares a p99 of 45 ms. At 8× the caller waits 48.5 ms at p99.
        { id: "api", componentId: "app-server", replicas: 6 },
      ],
      edges: [edge("client-api", "client", "api", { retry: { attempts: 3 } })],
    };
    const { input, solution } = solveDesign(design);

    const [finding] = findingsAt(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      {
        op: "patchEdge",
        edgeId: "client-api",
        patch: { timeoutMs: 194 }, // 48.5 ms × 4
      },
    ]);

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );
    expect(findingsAt(rule, repaired)).toEqual([]);
  });

  it("retry.without-timeout: counts the edge's network time once, inside the caller wait", () => {
    const rule = ruleFor("retry.without-timeout");
    const design: Design = {
      title: "Retries across a hop, no timeout",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6 },
      ],
      edges: [edge("client-api", "client", "api", { retry: { attempts: 3 }, networkMs: 70 })],
    };
    const { input, solution } = solveDesign(design);

    const [finding] = findingsAt(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");
    const commands = resolveFix(rule, subject, design, COMPONENTS, solution, input);

    expect(commands).toEqual([
      {
        op: "patchEdge",
        edgeId: "client-api",
        patch: { timeoutMs: 438 }, // 109.5 ms × 4, and the wait holds the 70 ms hop
      },
    ]);
    const atRest = solveDesign(applyFix(design, commands), 1).solution;
    expect(atRest.edges["client-api"]?.timeoutRate).toBeLessThan(0.01);
  });

  it("retry.without-timeout: takes the target's latency and the hop where the caller does not wait", () => {
    const rule = ruleFor("retry.without-timeout");
    const design: Design = {
      title: "Retries on a queue, no timeout",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6 },
      ],
      edges: [
        edge("client-api", "client", "api", {
          mode: "async",
          retry: { attempts: 3 },
          networkMs: 5,
        }),
      ],
    };
    const { input, solution } = solveDesign(design);

    const [finding] = findingsAt(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      {
        op: "patchEdge",
        edgeId: "client-api",
        patch: { timeoutMs: 214 }, // (48.5 ms + the 5 ms hop) × 4
      },
    ]);
  });

  it("a timeout from the caller wait counts the edge's network time once", () => {
    const rule = buildSaturatedCallRule();
    const design: Design = {
      title: "Saturated downstream across a hop",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6 },
        { id: "db", componentId: "nosql-store", replicas: 1 },
      ],
      edges: [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", { fanout: 3, networkMs: 70 }),
      ],
    };
    const { input, solution } = solveDesign(design, 8);

    const [finding] = findingsAt(rule, design, 8);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");
    const commands = resolveFix(rule, subject, design, COMPONENTS, solution, input);

    expect(commands).toEqual([
      {
        op: "patchEdge",
        edgeId: "api-db",
        patch: { timeoutMs: 773 }, // 193.3 ms × 4, and the wait holds the 70 ms hop
      },
    ]);
    const atRest = solveDesign(applyFix(design, commands), 1).solution;
    expect(atRest.edges["api-db"]?.timeoutRate).toBeLessThan(0.01);
  });

  it("a timeout from the wait of a saturated target fails no call at 8×", () => {
    /*
     * ADR-049 reverses Phase 12 here. The declared p99 of nosql-store (18 ms) gave 36 ms, and
     * at 8× the saturated store answers in 120 ms, so every call timed out. The solved wait is
     * "however slow it is while broken", and a margin above it stops a wait with no end and
     * fails no call that the store answers.
     */
    const rule = buildSaturatedCallRule();
    const design: Design = {
      title: "Saturated downstream",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6 },
        { id: "db", componentId: "nosql-store", replicas: 1 },
      ],
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    };
    const { input, solution } = solveDesign(design, 8);

    const [finding] = findingsAt(rule, design, 8);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");
    const commands = resolveFix(rule, subject, design, COMPONENTS, solution, input);

    expect(commands).toEqual([
      {
        op: "patchEdge",
        edgeId: "api-db",
        patch: { timeoutMs: 493 }, // 123.3 ms × 4
      },
    ]);

    const repaired = applyFix(design, commands);
    expect(findingsAt(rule, repaired, 8)).toEqual([]);
    const atEight = solveDesign(repaired, 8).solution;
    expect(atEight.edges["api-db"]?.timeoutRate).toBeLessThan(0.01);
    expect(atEight.system.errorRate).toBeCloseTo(solution.system.errorRate, 4);
  });

  it("datastore.hot-shard: replicas do nothing until they pass the shard count", () => {
    /*
     * The nuance the split made expressible, and it is the one worth fixing:
     * machines relieve a hot partition only once there are more of them than
     * partitions.
     *
     * `replicas / shards` is how many copies each partition has, and a hot
     * partition is readable from every copy of it. Four machines over four
     * partitions is one copy each, so the hot one is confined to a single box
     * and a second, third and fourth machine do nothing for it. From the fifth
     * machine on, each one adds a share of a copy, and capacity scales
     * linearly.
     *
     * SCHEMA says `keySkew` is "the parameter that makes 'just add
     * replicas' visibly fail to fix a hot partition". It is right in the range
     * anyone is actually in (machines at or below the partition count), and
     * stops being right past it — which is a better lesson than either
     * unqualified version, and neither of the two formulas before this one
     * could say it.
     */
    const rule = ruleFor("datastore.hot-shard");
    const withReplicas = (replicas: number): Design => ({
      title: "Hot key, more machines",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "nosql-store", replicas, params: { keySkew: 0.8 } },
      ],
      edges: [edge("client-db", "client", "db")],
    });

    // nosql-store declares four partitions, so two and four machines are one
    // copy apiece and read the same.
    [2, 4].forEach((replicas) => {
      expect(findingsAt(rule, withReplicas(replicas), 8).map((each) => each.ruleId)).toEqual([
        "datastore.hot-shard",
      ]);
    });

    // Eight machines give the hot partition two copies.
    [8, 16].forEach((replicas) => {
      expect(findingsAt(rule, withReplicas(replicas), 8)).toEqual([]);
    });
  });

  it("capacity.at-limit: sizes a store with a shard count that nobody could type", () => {
    // The inspector stops at 4,096. A file does not, and the search listed each size up to it.
    const rule = ruleFor("capacity.at-limit");
    const shards = 1_000_000_000;
    const design: Design = {
      title: "A billion shards",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "nosql-store", replicas: 1, params: { shards } },
      ],
      edges: [edge("client-db", "client", "db")],
    };
    const { input, solution } = solveDesign(design, 15);
    const [subject] = findingsAt(rule, design, 15)[0]?.subjects ?? [];
    if (!subject) throw new Error("fixture: expected the full store to fire");

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );

    const replicas = repaired.nodes.find((node) => node.id === "db")?.replicas ?? 0;
    expect(shards % replicas).toBe(0);
    expect(findingsAt(rule, repaired, 15)).toEqual([]);
  });

  it("datastore.hot-shard: adds a whole copy of every shard, because a machine past one holds a single shard", () => {
    const rule = ruleFor("datastore.hot-shard");
    const design: Design = {
      title: "Hot key, past the shard count",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "nosql-store", replicas: 4, params: { keySkew: 0.3 } },
      ],
      edges: [edge("client-db", "client", "db")],
    };
    const { input, solution } = solveDesign(design, 15);

    const [finding] = findingsAt(rule, design, 15);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      { op: "setReplicas", nodeId: "db", replicas: 8 },
    ]);

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );
    expect(findingsAt(rule, repaired, 15)).toEqual([]);
  });

  it("datastore.hot-shard: does not raise shards where replicas alone clear", () => {
    // Four shards at keySkew 0.5 cap four machines at 19,200 rps. A second copy
    // of each shard clears 20,000 with the shards as they are.
    expect(resolveHotShard(hotStore(0.5), 20_000, 0)).toEqual({
      commands: [{ op: "setReplicas", nodeId: "db", replicas: 8 }],
      repairedFindings: [],
    });
  });

  it("datastore.hot-shard: finds a fix past the ceiling of shards and replicas raised together", () => {
    expect(resolveHotShard(hotStore(0.5), 30_000, 0)).toEqual({
      commands: [{ op: "setReplicas", nodeId: "db", replicas: 8 }],
      repairedFindings: [],
    });
  });

  it("datastore.hot-shard: goes from a machine past a whole copy to the next whole copy", () => {
    const fiveMachines: Design = {
      ...hotStore(0.5),
      nodes: hotStore(0.5).nodes.map((each) =>
        each.id === "db" ? { ...each, replicas: 5 } : each,
      ),
    };
    expect(resolveHotShard(fiveMachines, 30_000, 0)).toEqual({
      commands: [{ op: "setReplicas", nodeId: "db", replicas: 8 }],
      repairedFindings: [],
    });
  });

  it("capacity.at-limit: keeps a stream at a size where each broker holds as many partitions", () => {
    // event-stream has 12 partitions, so 3 brokers hold 4 each, and 12 is not the next size.
    const rule = ruleFor("capacity.at-limit");
    const design: Design = {
      title: "A stream at its limit",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "events", componentId: "event-stream", replicas: 2 },
      ],
      edges: [edge("client-events", "client", "events")],
    };
    const { input, solution } = solveStore(design, 100_000, 0);
    const [finding] = evaluateRules(
      [rule],
      buildRuleContext(design, solution, COMPONENTS, input.workload),
    );
    const [subject] = finding?.subjects ?? [];
    if (!subject) throw new Error("fixture: expected the stream to be at its limit");

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      { op: "setReplicas", nodeId: "events", replicas: 3 },
    ]);
  });

  it("datastore.hot-shard: raises shards too when writes stop replicas alone from clearing", () => {
    // Every copy of a shard takes each of its writes, so with writes only a
    // machine added past the shard count adds as much work as capacity.
    expect(resolveHotShard(hotStore(0.3), 30_000, 1)).toEqual({
      commands: [
        { op: "setReplicas", nodeId: "db", replicas: 8 },
        { op: "setParam", nodeId: "db", key: "shards", value: 8 },
      ],
      repairedFindings: [],
    });
  });

  const BREAKER = { openMs: 5000 };

  it("circuit-breaker.would-be-tripping: bumps replicas alone, no downstream dependency", () => {
    const rule = ruleFor("circuit-breaker.would-be-tripping");
    const design: Design = {
      title: "Timing out",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 1 },
      ],
      edges: [edge("client-api", "client", "api", { timeoutMs: 40, circuitBreaker: BREAKER })],
    };
    const { input, solution } = solveDesign(design, 4);

    const [finding] = findingsAt(rule, design, 4);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");
    expect(subject).toEqual({ kind: "edge", id: "client-api" });

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      { op: "setReplicas", nodeId: "api", replicas: 3 },
    ]);

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );
    expect(findingsAt(rule, repaired, 4)).toEqual([]);

    // Three and not six, because congestion stopped assuming one server — and
    // SMALLEST is the resolver's contract, so two has to still fire. Without
    // this the assertion above would pass for any number that happens to work.
    const twoReplicas = applyFix(design, [{ op: "setReplicas", nodeId: "api", replicas: 2 }]);
    expect(findingsAt(rule, twoReplicas, 4)).not.toEqual([]);
  });

  it("circuit-breaker.would-be-tripping: adds a whole copy of every shard", () => {
    const rule = ruleFor("circuit-breaker.would-be-tripping");
    const design: Design = {
      title: "Timing out, sharded downstream",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6, params: WIDE_POOL },
        { id: "db", componentId: "nosql-store", replicas: 4 },
      ],
      edges: [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", { fanout: 3, timeoutMs: 40, circuitBreaker: BREAKER }),
      ],
    };
    const { input, solution } = solveDesign(design, 8);

    const [finding] = findingsAt(rule, design, 8);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");
    expect(subject).toEqual({ kind: "edge", id: "api-db" });

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      { op: "setReplicas", nodeId: "db", replicas: 8 },
    ]);

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );
    expect(findingsAt(rule, repaired, 8)).toEqual([]);
  });

  it("circuit-breaker.would-be-tripping: throws rather than returning a fix that would not clear it", () => {
    // A 2ms timeout is tighter than app-server's own baseline p50
    // (12ms) — no amount of capacity brings latency below the threshold.
    const rule = ruleFor("circuit-breaker.would-be-tripping");
    const design: Design = {
      title: "Timeout tighter than baseline latency",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 1 },
      ],
      edges: [edge("client-api", "client", "api", { timeoutMs: 2, circuitBreaker: BREAKER })],
    };
    const { input, solution } = solveDesign(design, 4);

    const [finding] = findingsAt(rule, design, 4);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(() => resolveFix(rule, subject, design, COMPONENTS, solution, input)).toThrow(
      /no capacity fix within reach/,
    );
  });

  it("datastore.hot-shard: throws rather than returning a fix that would not clear it", () => {
    // Writes only, so replicas alone add as much work as capacity, and keySkew
    // 0.5 caps shards and replicas raised together at 24,000 rps.
    expect(() => resolveHotShard(hotStore(0.5), 30_000, 1)).toThrow(/no capacity fix within reach/);
  });

  it("retry.without-timeout: gives a call that answers at once a timeout of 1 ms, never 0", () => {
    const rule = ruleFor("retry.without-timeout");
    const design: Design = {
      title: "Sessions in memory",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 4 },
        {
          id: "sessions",
          componentId: "keyvalue-store",
          replicas: 2,
          params: { serviceTimeP50Ms: 0.05, serviceTimeP99Ms: 0.1 },
        },
      ],
      edges: [
        edge("client-api", "client", "api"),
        edge("api-sessions", "api", "sessions", { retry: { attempts: 3 } }),
      ],
    };
    const { input, solution } = solveDesign(design);
    const [finding] = findingsAt(rule, design, 1);
    const [subject] = finding?.subjects ?? [];
    if (!subject) throw new Error("fixture: expected the retried call to fire");

    const commands = resolveFix(rule, subject, design, COMPONENTS, solution, input);
    expect(commands).toEqual([
      { op: "patchEdge", edgeId: "api-sessions", patch: { timeoutMs: 1 } },
    ]);
    expect(findingsAt(rule, applyFix(design, commands), 1)).toEqual([]);
  });

  it("throws rather than guessing when a value source doesn't match the field it names", () => {
    // callerWait resolves timeoutMs, not replicas — every shipped rule that
    // fixes replicas uses one of the three capacity kinds instead, so this
    // mismatch is synthesized rather than real.
    const rule: ChangeRule = {
      ...ruleFor("spof.single-instance-store"),
      fix: {
        kind: "change",
        field: "replicas",
        valueFrom: { kind: "callerWait", trafficFactor: 8, percentile: "p99", marginFactor: 4 },
      },
    };
    const design: Design = {
      title: "Solo store",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "nosql-store", replicas: 1 },
      ],
      edges: [edge("client-db", "client", "db")],
    };
    const { input, solution } = solveDesign(design);

    expect(() =>
      resolveFix(rule, { kind: "node", id: "db" }, design, COMPONENTS, solution, input),
    ).toThrow(/"callerWait" value source, which resolveFix cannot build a command for yet/);
  });

  /**
   * `replicas` is the only node field any shipped rule fixes, so the guard that
   * says so has never had a rule to fire against. Fixed here because a fix
   * naming another node field would otherwise be answered with a `setReplicas`
   * that has nothing to do with what it asked for.
   */
  it("refuses a node field it has no command for, rather than setting replicas", () => {
    const rule: ChangeRule = {
      ...ruleFor("spof.single-instance-store"),
      fix: { kind: "change", field: "concurrency" },
    };
    const design: Design = {
      title: "Solo store",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "nosql-store", replicas: 1 },
      ],
      edges: [edge("client-db", "client", "db")],
    };
    const { input, solution } = solveDesign(design);

    expect(() =>
      resolveFix(rule, { kind: "node", id: "db" }, design, COMPONENTS, solution, input),
    ).toThrow(/fixes node field "concurrency", which resolveFix cannot build a command for yet/);
  });

  /**
   * A node-kind rule reaching for a value source that reads an edge. The three
   * that do share one resolver now, so the kind they were handed has to survive
   * into the message — it is the only thing telling an author which of their
   * `valueFrom`s was pointed at the wrong subject.
   */
  it("names the value source when one that needs an edge is given a node", () => {
    const rule: ChangeRule = {
      ...ruleFor("spof.single-instance-store"),
      fix: { kind: "change", field: "replicas", valueFrom: { kind: "replicasForTimeoutRate" } },
    };
    const design: Design = {
      title: "Solo store",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "nosql-store", replicas: 1 },
      ],
      edges: [edge("client-db", "client", "db")],
    };
    const { input, solution } = solveDesign(design);

    expect(() =>
      resolveFix(rule, { kind: "node", id: "db" }, design, COMPONENTS, solution, input),
    ).toThrow(/replicasForTimeoutRate value source needs an edge subject/);
  });

  it("retry.storm: bumps replicas alone, no downstream dependency", () => {
    const rule = ruleFor("retry.storm");
    const design: Design = {
      title: "Retry storm",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 1 },
      ],
      edges: [edge("client-api", "client", "api", { retry: { attempts: 3 } })],
    };
    const { input, solution } = solveDesign(design, 4);

    const [finding] = findingsAt(rule, design, 4);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");
    expect(subject).toEqual({ kind: "edge", id: "client-api" });

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      { op: "setReplicas", nodeId: "api", replicas: 3 },
    ]);

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );
    expect(findingsAt(rule, repaired, 4)).toEqual([]);
  });

  it("retry.storm: adds a whole copy of every shard", () => {
    const stated = ruleFor("retry.storm");
    // Without the budget, which holds here: this is the replica search itself.
    const rule: ChangeRule = { ...stated, fix: { ...stated.fix, retryBudgetFirst: false } };
    const design: Design = {
      title: "Retry storm, sharded downstream",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6, params: WIDE_POOL },
        { id: "db", componentId: "nosql-store", replicas: 1 },
      ],
      edges: [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", { fanout: 3, retry: { attempts: 3 } }),
      ],
    };
    const { input, solution } = solveDesign(design, 8);

    const [finding] = findingsAt(rule, design, 8);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");
    expect(subject).toEqual({ kind: "edge", id: "api-db" });

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      { op: "setReplicas", nodeId: "db", replicas: 8 },
    ]);

    const repaired = applyFix(
      design,
      resolveFix(rule, subject, design, COMPONENTS, solution, input),
    );
    expect(findingsAt(rule, repaired, 8)).toEqual([]);
  });

  it("retry.storm: amplification decreases monotonically as capacity rises", () => {
    // The search's whole correctness rests on this — Phase 13
    // asks for it confirmed by a test, not assumed. Same design as the
    // unsharded case above, at three replica counts spanning its own
    // clearing boundary (1 and 2 still fire, 3 clears).
    const designAt = (apiReplicas: number): Design => ({
      title: "Retry storm",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: apiReplicas },
      ],
      edges: [edge("client-api", "client", "api", { retry: { attempts: 3 } })],
    });

    const amplificationAt = (apiReplicas: number): number => {
      const { solution } = solveDesign(designAt(apiReplicas), 4);
      const amplification = solution.edges["client-api"]?.amplification;
      if (amplification === undefined)
        throw new Error("fixture: expected the edge to have settled");
      return amplification;
    };

    const atOne = amplificationAt(1);
    const atTwo = amplificationAt(2);
    const atThree = amplificationAt(3);
    expect(atOne).toBeGreaterThan(atTwo);
    expect(atTwo).toBeGreaterThan(atThree);
  });
});

describe("a fix for a retry storm", () => {
  /** An app that calls a SQL store with retries and a timeout, at a stated rate. */
  const retriedStore = (rps: number, timeoutMs: number) => {
    const design: Design = {
      title: "Retried store",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 4, params: { shedAbove: 1 } },
        { id: "db", componentId: "sql-store", replicas: 1, params: { shedAbove: 1 } },
      ],
      edges: [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", { retry: { attempts: 3 }, timeoutMs }),
      ],
    };
    const input: SolveInput = {
      design,
      workload: { ...buildDefaultWorkload("client"), rps },
      registryVersion: "test",
      trafficFactor: 1,
    };
    return { design, input, solution: solveWithRetryStorm(input, { components: COMPONENTS }) };
  };

  const findingsOn = (rule: Rule, { design, input, solution }: ReturnType<typeof retriedStore>) =>
    evaluateRules([rule], buildRuleContext(design, solution, COMPONENTS, input.workload));

  const resolveAndApply = (rule: ChangeRule, solved: ReturnType<typeof retriedStore>) => {
    const commands = resolveFix(
      rule,
      { kind: "edge", id: "api-db" },
      solved.design,
      COMPONENTS,
      solved.solution,
      solved.input,
    );
    const design = applyFix(solved.design, commands);
    const input = { ...solved.input, design };
    return {
      commands,
      repaired: { design, input, solution: solveWithRetryStorm(input, { components: COMPONENTS }) },
    };
  };

  const budgetOn = (edgeId: string): Command => ({
    op: "patchEdge",
    edgeId,
    patch: { retry: { attempts: 3, budgetShare: 0.2 } },
  });

  /** The same design with a second store, which the app calls in the same way. */
  const withSecondStore = (design: Design, timeoutMs: number): Design => ({
    ...design,
    nodes: [
      ...design.nodes,
      { id: "other", componentId: "sql-store", replicas: 1, params: { shedAbove: 1 } },
    ],
    edges: [
      ...design.edges,
      edge("api-other", "api", "other", { retry: { attempts: 3 }, timeoutMs }),
    ],
  });

  const solveShown = (design: Design, { input }: ReturnType<typeof retriedStore>) => {
    const next = { ...input, design };
    return {
      design,
      input: next,
      solution: solveWithRetryStorm(next, { components: COMPONENTS }),
    };
  };

  it("retry.storm-can-start: sets a budget of 20%, and no burst can start a storm", () => {
    const rule = ruleFor("retry.storm-can-start");
    const solved = retriedStore(2000, 40);
    expect(solved.solution.retryStorm?.state).toBe("fails-in-a-burst");
    expect(findingsOn(rule, solved)).toHaveLength(1);

    const { commands, repaired } = resolveAndApply(rule, solved);

    expect(commands).toEqual([budgetOn("api-db")]);
    expect(repaired.solution.retryStorm?.state).toBe("calm");
    expect(findingsOn(rule, repaired)).toEqual([]);
  });

  /**
   * A budget of 20% ends the first storm at the traffic of the design, and at 1.3 times that
   * traffic each request fails with it. A simulation of the events fails 12% with that budget
   * already at the traffic of the design, so the budget is refused and the store gets more
   * replicas. At 1.3 times the traffic each request of the design fails before the fix too.
   */
  it.each([
    { trafficFactor: 1, state: "retry-storm" },
    { trafficFactor: 1.3, state: "calm" },
  ])("retry.storm: adds replicas where no budget holds, at $trafficFactor times", (row) => {
    const rule = ruleFor("retry.storm");
    const base = retriedStore(3000, 16);
    const input = { ...base.input, trafficFactor: row.trafficFactor };
    const solved = solveShown(base.design, { ...base, input });
    expect(solved.solution.retryStorm?.state).toBe(row.state);
    expect(findingsOn(rule, solved)).toHaveLength(1);

    const { commands, repaired } = resolveAndApply(rule, solved);

    expect(commands).toEqual([{ op: "setReplicas", nodeId: "db", replicas: 3 }]);
    expect(repaired.solution.retryStorm?.state).toBe("calm");
    expect(findingsOn(rule, repaired)).toEqual([]);
  });

  it("sets 10% where 20% does not hold", () => {
    const design: Design = {
      title: "Retried store under a wide app",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        {
          id: "api",
          componentId: "app-server",
          replicas: 8,
          params: { shedAbove: 1, concurrency: 1000 },
        },
        { id: "db", componentId: "sql-store", replicas: 1, params: { shedAbove: 1 } },
      ],
      edges: [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", { retry: { attempts: 3 }, timeoutMs: 20 }),
      ],
    };
    const solved = solveShown(design, retriedStore(2600, 20));

    const { commands } = resolveAndApply(ruleFor("retry.storm-can-start"), solved);

    expect(commands).toEqual([
      { op: "patchEdge", edgeId: "api-db", patch: { retry: { attempts: 3, budgetShare: 0.1 } } },
    ]);
  });

  it("puts a budget on each call that retries, where one on the named call is not enough", () => {
    const rule = ruleFor("retry.storm-can-start");
    const base = retriedStore(2000, 40);
    const solved = solveShown(withSecondStore(base.design, 40), base);

    const { commands, repaired } = resolveAndApply(rule, solved);

    expect(commands).toEqual([budgetOn("api-db"), budgetOn("api-other")]);
    expect(repaired.solution.retryStorm?.state).toBe("calm");
  });

  it("keeps a tighter budget, and leaves a request class that does not retry", () => {
    const base = retriedStore(2000, 40);
    const byClass: Design = {
      ...base.design,
      edges: [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", {
          timeoutMs: 40,
          retry: {
            byRequestClass: { once: { attempts: 1 }, tight: { attempts: 3, budgetShare: 0.05 } },
            default: { attempts: 3 },
          },
        }),
      ],
    };

    const { commands } = resolveAndApply(
      ruleFor("retry.storm-can-start"),
      solveShown(byClass, base),
    );

    expect(commands).toEqual([
      {
        op: "patchEdge",
        edgeId: "api-db",
        patch: {
          retry: {
            byRequestClass: { once: { attempts: 1 }, tight: { attempts: 3, budgetShare: 0.05 } },
            default: { attempts: 3, budgetShare: 0.2 },
          },
        },
      },
    ]);
  });
});

describe("resolveFixForFinding", () => {
  it("dedupes to one command when two subjects resolve to the identical fix", () => {
    // Same cache, two miss edges to two different stores — both subjects
    // satisfy the rule's `from.node` clause identically, so
    // "fix the cache" should be one command, not the same setReplicas twice.
    const rule = buildSoloCacheRule();
    const design: Design = {
      title: "One cache, two stores",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "cache", componentId: "cache", replicas: 1 },
        { id: "store-a", componentId: "nosql-store", replicas: 3 },
        { id: "store-b", componentId: "nosql-store", replicas: 3 },
      ],
      edges: [
        edge("client-cache", "client", "cache"),
        edge("cache-a", "cache", "store-a"),
        edge("cache-b", "cache", "store-b"),
      ],
    };
    const { input, solution } = solveDesign(design);

    const [finding] = findingsAt(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    expect(finding.subjects).toHaveLength(2);

    expect(
      resolveFixForFinding(rule, finding, design, COMPONENTS, solution, input).command,
    ).toEqual({
      op: "setReplicas",
      nodeId: "cache",
      replicas: 2,
    });
  });

  it("datastore.too-small-without-its-cache: sizes the store for each read, and no larger", () => {
    const rule = ruleFor("datastore.too-small-without-its-cache");
    const design: Design = {
      title: "One cache",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "cache", componentId: "cache", replicas: 3 },
        { id: "db", componentId: "sql-store", replicas: 1 },
      ],
      edges: [edge("client-cache", "client", "cache"), edge("cache-db", "cache", "db")],
    };
    const { input, solution } = solveDesign(design, 8);

    const [subject] = findingsAt(rule, design, 8)[0]?.subjects ?? [];
    if (!subject) throw new Error("fixture: expected the trips design to fire");
    const commands = resolveFix(rule, subject, design, COMPONENTS, solution, input);
    const [command] = commands;
    if (command?.op !== "setReplicas") throw new Error("fixture: expected a change of replicas");

    expect(command.nodeId).toBe("db");
    expect(findingsAt(rule, applyFix(design, commands), 8)).toEqual([]);
    const oneLess = { ...command, replicas: command.replicas - 1 };
    expect(findingsAt(rule, applyFix(design, [oneLess]), 8)).toHaveLength(1);
  });

  it("scale.little-capacity-left: adds a replica to a store at 85% of its capacity", () => {
    const rule = ruleFor("scale.little-capacity-left");
    const design: Design = {
      title: "One primary",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "sql-store", replicas: 1 },
      ],
      edges: [edge("client-db", "client", "db")],
    };
    const { input, solution } = solveDesign(design, 1.7);

    const [subject] = findingsAt(rule, design, 1.7)[0]?.subjects ?? [];
    if (!subject) throw new Error("fixture: expected the trips design to fire");

    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toEqual([
      { op: "setReplicas", nodeId: "db", replicas: 2 },
    ]);
  });

  it("call.without-timeout: gives a call the timeout that its caller's wait asks for", () => {
    const rule = ruleFor("call.without-timeout");
    const design: Design = {
      title: "One call",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 6 },
        { id: "db", componentId: "nosql-store", replicas: 3 },
      ],
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
    };
    const { input, solution } = solveDesign(design);

    const subjects = findingsAt(rule, design)[0]?.subjects ?? [];
    expect(subjects).toEqual([{ kind: "edge", id: "api-db" }]);

    const [subject] = subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");
    expect(resolveFix(rule, subject, design, COMPONENTS, solution, input)).toMatchObject([
      { op: "patchEdge", edgeId: "api-db", patch: { timeoutMs: expect.any(Number) as number } },
    ]);
  });

  it("capacity.at-limit: sizes a full sql-store until it refuses nothing", () => {
    const rule = ruleFor("capacity.at-limit");
    const design: Design = {
      title: "One full node",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "target", componentId: "sql-store", replicas: 1 },
      ],
      edges: [edge("client-target", "client", "target")],
    };
    const { input, solution } = solveDesign(design, 4);

    const [subject] = findingsAt(rule, design, 4)[0]?.subjects ?? [];
    if (!subject) throw new Error("fixture: expected the node to be full");
    const commands = resolveFix(rule, subject, design, COMPONENTS, solution, input);

    expect(commands).toMatchObject([{ op: "setReplicas", nodeId: "target" }]);
    expect(findingsAt(rule, applyFix(design, commands), 4)).toEqual([]);
  });

  it("scale.fixed-fleet-saturated: sizes a full app-server until it refuses nothing", () => {
    const rule = ruleFor("scale.fixed-fleet-saturated");
    const design: Design = {
      title: "One full node",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "target", componentId: "app-server", replicas: 1 },
      ],
      edges: [edge("client-target", "client", "target")],
    };
    const { input, solution } = solveDesign(design, 8);

    const [subject] = findingsAt(rule, design, 8)[0]?.subjects ?? [];
    if (!subject) throw new Error("fixture: expected the node to be full");
    const commands = resolveFix(rule, subject, design, COMPONENTS, solution, input);

    expect(commands).toMatchObject([{ op: "setReplicas", nodeId: "target" }]);
    expect(findingsAt(rule, applyFix(design, commands), 8)).toEqual([]);
  });

  it("batches distinct commands when a rule fires on more than one real subject", () => {
    const rule = ruleFor("spof.single-instance-store");
    const design: Design = {
      title: "Two solo stores",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db1", componentId: "nosql-store", replicas: 1 },
        { id: "db2", componentId: "nosql-store", replicas: 1 },
      ],
      edges: [edge("client-db1", "client", "db1"), edge("client-db2", "client", "db2")],
    };
    const { input, solution } = solveDesign(design);

    const [finding] = findingsAt(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    expect(finding.subjects).toHaveLength(2);

    const { command } = resolveFixForFinding(rule, finding, design, COMPONENTS, solution, input);
    expect(command).toEqual({
      op: "batch",
      label: rule.title,
      commands: [
        { op: "setReplicas", nodeId: "db1", replicas: 2 },
        { op: "setReplicas", nodeId: "db2", replicas: 2 },
      ],
    });

    const { design: repaired } = applyCommand(design, command);
    expect(findingsAt(rule, repaired)).toEqual([]);
  });

  it("flattens a subject's own multi-command fix into the same list a batch would produce", () => {
    // Where replicas alone cannot clear the store, its one subject resolves to
    // two Commands — this proves resolveFixForFinding's flatMap absorbs that
    // into a real, applicable batch rather than nesting one Command inside
    // another.
    const rule = ruleFor("datastore.hot-shard");
    const design = hotStore(0.3);
    const { input, solution } = solveStore(design, 30_000, 1);

    const [finding] = evaluateRules(
      [rule],
      buildRuleContext(design, solution, COMPONENTS, input.workload),
    );
    if (!finding) throw new Error("fixture: expected the hot store to fire");
    expect(finding.subjects).toHaveLength(1);

    const { command } = resolveFixForFinding(rule, finding, design, COMPONENTS, solution, input);
    expect(command).toEqual({
      op: "batch",
      label: rule.title,
      commands: [
        { op: "setReplicas", nodeId: "db", replicas: 8 },
        { op: "setParam", nodeId: "db", key: "shards", value: 8 },
      ],
    });

    const { design: repaired } = applyCommand(design, command);
    const resolved = solveStore(repaired, 30_000, 1);
    expect(
      evaluateRules(
        [rule],
        buildRuleContext(repaired, resolved.solution, COMPONENTS, resolved.input.workload),
      ),
    ).toEqual([]);
  });
});

describe("a fix for a full thread pool", () => {
  const rule = ruleFor("service.thread-pool-full");

  /** The issue on one node, and its fix, at `rps` reads a second. */
  const fixPoolOf = (design: Design, nodeId: string, rps: number, trafficFactor = 1) => {
    const workload: WorkloadInput = {
      rps,
      requestClasses: [
        {
          id: "all",
          label: "Requests",
          entryNodeId: "client",
          kind: "read",
          traffic: { share: 1 },
        },
      ],
    };
    const input: SolveInput = { design, workload, registryVersion: "test", trafficFactor };
    const solution = solve(input, { components: COMPONENTS });
    const context = buildRuleContext(design, solution, COMPONENTS, workload, trafficFactor);
    const finding = evaluateRules([rule], context).find((each) => each.subjects[0]?.id === nodeId);
    if (!finding) throw new Error(`fixture: expected the pool of "${nodeId}" to be full`);
    return () => resolveFixForFinding(rule, finding, design, COMPONENTS, solution, input);
  };

  const chain = (nodes: Design["nodes"], edges: Edge[]): Design => ({
    title: "Threads that wait",
    nodes: [{ id: "client", componentId: "client", replicas: 1 }, ...nodes],
    edges,
  });

  it("adds replicas where the threads wait on a provider that is slow and not full", () => {
    const design = chain(
      [
        { id: "api", componentId: "app-server", replicas: 2 },
        { id: "pay", componentId: "external-api", replicas: 1 },
      ],
      [
        edge("client-api", "client", "api", { timeoutMs: 5000 }),
        edge("api-pay", "api", "pay", { timeoutMs: 3000 }),
      ],
    );

    // 36.4% of the requests fail before, and 0.1% with 4 replicas.
    const { command, after } = fixPoolOf(design, "api", 1500)();

    expect(command).toMatchObject({ op: "setReplicas", nodeId: "api", replicas: 4 });
    expect(after.system.errorRate).toBeLessThan(0.01);
  });

  it("names the full node that the threads wait on, where replicas here leave as many failing", () => {
    const design = chain(
      [
        { id: "web", componentId: "app-server", replicas: 4 },
        { id: "pricing", componentId: "app-server", replicas: 1 },
      ],
      [
        edge("client-web", "client", "web", { timeoutMs: 5000 }),
        edge("web-pricing", "web", "pricing"),
      ],
    );

    expect(fixPoolOf(design, "web", 4000)).toThrow(
      expect.objectContaining({
        reason: "stillFails",
        remaining: expect.objectContaining({ subject: { kind: "node", id: "pricing" } }),
      }) as Error,
    );
  });

  it("names the full store that the threads wait on, where replicas here change no failure", () => {
    const design = chain(
      [
        { id: "lb", componentId: "load-balancer", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 4 },
        { id: "db", componentId: "sql-store", replicas: 2 },
      ],
      [
        edge("client-lb", "client", "lb", { timeoutMs: 2000 }),
        edge("lb-api", "lb", "api", { timeoutMs: 1500 }),
        edge("api-db", "api", "db", { timeoutMs: 1000 }),
      ],
    );

    // 10 replicas of the api leave 10.1% failing at the store, as 4 do. The api refuses 0.15%
    // itself, so the fix must halve the failures: its threads queue because they wait on the store.
    expect(fixPoolOf(design, "api", 500, 16)).toThrow(
      expect.objectContaining({
        reason: "stillFails",
        remaining: expect.objectContaining({ subject: { kind: "node", id: "db" } }),
      }) as Error,
    );
  });
});

describe("a fix for a node with no replicas", () => {
  it("gives it the replicas that serve its requests", () => {
    const rule = ruleFor("capacity.no-replicas");
    const design: Design = {
      title: "No replicas",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 0 },
      ],
      edges: [edge("client-api", "client", "api", { timeoutMs: 2000 })],
    };
    const { input, solution } = solveStore(design, 300, 0);
    const context = buildRuleContext(design, solution, COMPONENTS, input.workload, 1);
    const [finding] = evaluateRules([rule], context);
    if (!finding) throw new Error("fixture: expected a node with no replicas");

    const { command, after } = resolveFixForFinding(
      rule,
      finding,
      design,
      COMPONENTS,
      solution,
      input,
    );

    expect(command).toMatchObject({ op: "setReplicas", nodeId: "api", replicas: 1 });
    expect(after.system.errorRate).toBeLessThan(0.01);
  });
});

describe("a fix for messages that a full target loses", () => {
  /** The issue of `rule` on one call, and its fix, at `rps` reads a second. */
  const fixCallOf = (rule: ChangeRule, design: Design, edgeId: string, rps: number) => {
    const workload: WorkloadInput = {
      rps,
      requestClasses: [
        {
          id: "all",
          label: "Requests",
          entryNodeId: "client",
          kind: "read",
          traffic: { share: 1 },
        },
      ],
    };
    const input: SolveInput = { design, workload, registryVersion: "test", trafficFactor: 1 };
    const solution = solve(input, { components: COMPONENTS });
    const context = buildRuleContext(design, solution, COMPONENTS, workload, 1);
    const finding = evaluateRules([rule], context).find((each) => each.subjects[0]?.id === edgeId);
    if (!finding) throw new Error(`fixture: expected \`${rule.id}\` on "${edgeId}"`);
    return {
      solution,
      ...resolveFixForFinding(rule, finding, design, COMPONENTS, solution, input),
    };
  };

  it("adds replicas to the consumer of a queue, until it loses no messages", () => {
    const design: Design = {
      title: "A worker behind a queue",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 2 },
        { id: "jobs", componentId: "queue", replicas: 2 },
        { id: "worker", componentId: "worker", replicas: 2 },
      ],
      edges: [
        edge("client-api", "client", "api", { timeoutMs: 2000 }),
        edge("api-jobs", "api", "jobs", { mode: "async" }),
        edge("jobs-worker", "jobs", "worker", { mode: "async" }),
      ],
    };

    // The worker loses 52.5% of the messages before, and none with 5 replicas.
    const { command, after } = fixCallOf(
      ruleFor("queue.consumer-cannot-keep-up"),
      design,
      "jobs-worker",
      2000,
    );

    expect(command).toMatchObject({ op: "setReplicas", nodeId: "worker", replicas: 5 });
    expect(after.edges["jobs-worker"]?.errorRate).toBeLessThan(0.01);
  });

  it("adds replicas to the target of an async call, where the requests fail for another reason", () => {
    const design: Design = {
      title: "An audit call beside a full store",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 8 },
        { id: "db", componentId: "sql-store", replicas: 1 },
        { id: "audit", componentId: "app-server", replicas: 1 },
      ],
      edges: [
        edge("client-api", "client", "api", { timeoutMs: 5000 }),
        edge("api-db", "api", "db", { timeoutMs: 2000 }),
        edge("api-audit", "api", "audit", { mode: "async" }),
      ],
    };

    const { command, solution, after } = fixCallOf(
      ruleFor("async.silent-loss"),
      design,
      "api-audit",
      6000,
    );

    expect(command).toMatchObject({ op: "setReplicas", nodeId: "audit" });
    expect(after.edges["api-audit"]?.errorRate).toBeLessThan(0.01);
    // The store still refuses as many requests: that is an issue of its own.
    expect(after.system.errorRate).toBeGreaterThan(0.01);
    expect(after.system.errorRate).toBeCloseTo(solution.system.errorRate, 3);
  });
});

describe("a fix for a store that every write fills", () => {
  it("offers no size, so that the preview says to send fewer writes", () => {
    const rule = ruleFor("datastore.writes-fill-every-replica");
    const design: Design = {
      title: "Writes on every copy",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "sql-store", replicas: 4 },
      ],
      edges: [edge("client-db", "client", "db", { timeoutMs: 1000 })],
    };
    const { input, solution } = solveStore(design, 6000, 0.9);
    const context = buildRuleContext(design, solution, COMPONENTS, input.workload, 1);
    const [finding] = evaluateRules([rule], context);
    if (!finding) throw new Error("fixture: expected the writes to fill each copy");

    expect(() => resolveFixForFinding(rule, finding, design, COMPONENTS, solution, input)).toThrow(
      expect.objectContaining({ reason: "beyondCapacity" }) as Error,
    );
  });
});

describe("the coverage this file claims", () => {
  /**
   * The guard on the guard, borrowed from `rule-corpus.test.ts` — which
   * learned it the same way, by shipping a hand-maintained list that looked
   * like coverage. A rule that declares a `fix` and has no case here is a
   * one-click repair nobody has ever applied, and the file still reads as
   * complete.
   *
   * Covered rules are read out of this file's own source rather than listed
   * again: a list would be the thing it is guarding against, and a case that
   * never calls `ruleFor` is not a case.
   */
  it("resolves a fix for every rule with a change that the engine works out", () => {
    const source = readFileSync(fileURLToPath(import.meta.url), "utf8");
    const covered = new Set(
      [...source.matchAll(/ruleFor\("([^"]+)"\)/g)].map(([, ruleId]) => ruleId),
    );
    const declaring = RULES.filter(hasChangeFix).map((rule) => rule.id);

    expect(declaring.filter((ruleId) => !covered.has(ruleId))).toEqual([]);
  });
});
