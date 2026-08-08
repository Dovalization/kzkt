import { describe, expect, it } from "vitest";

import { applyCommand } from "@/design/commands";
import { resolveFix, resolveFixForFinding } from "@/design/fix";
import { loadComponentRegistry, loadRuleRegistry } from "@/registry/loader";
import { ruleContext } from "@/simulation/rules/context";
import { evaluateRules } from "@/simulation/rules/findings-pipeline";
import { solve } from "@/simulation/solver";
import { createDefaultWorkload } from "@/simulation/workload";

import type { Design, Edge } from "@/design/design";
import type { Command } from "@/design/history";
import type { Rule } from "@/registry/rule";
import type { Finding } from "@/simulation/output";

/**
 * Tier 1a, Phase 12 step 1 — `resolveFix` against the four rules whose
 * clearing value is computable from their own `match`, nothing authored.
 *
 * Every case proves the same two things: the `Command`s `resolveFix` builds
 * match what `docs/MILESTONE-12.md` specified, and applying them to the
 * design that tripped the rule actually clears it — not assumed from the
 * `Command` shape looking right, but checked by re-solving and
 * re-evaluating the same rule against the result.
 */

const COMPONENTS = loadComponentRegistry();
const RULES = loadRuleRegistry();

const ruleFor = (id: string): Rule => {
  const rule = RULES.find((candidate) => candidate.id === id);
  if (!rule) throw new Error(`fixture: no shipped rule named "${id}"`);
  return rule;
};

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

/** Applies every `Command` `resolveFix` returned for one subject, in order —
 *  one today for every rule shipped so far, more once the leader bound
 *  forces `replicas` and `shardCount` to move together. */
const applyFix = (design: Design, commands: readonly Command[]): Design =>
  commands.reduce((current, command) => applyCommand(current, command).design, design);

/** Findings for one rule against one design, at one traffic factor. */
const findingsFor = (rule: Rule, design: Design, trafficFactor = 0): Finding[] => {
  const workload = createDefaultWorkload(design.nodes[0]?.id ?? "");
  const solution = solve(
    { design, workload, registryVersion: "test", trafficFactor },
    { components: COMPONENTS },
  );
  return evaluateRules([rule], ruleContext(design, solution, COMPONENTS, workload));
};

describe("resolveFix", () => {
  it("spof.single-instance-store: bumps replicas to 2, the boundary past eq:1", () => {
    const rule = ruleFor("spof.single-instance-store");
    const design: Design = {
      schema: "sdc/design@1",
      id: "design-1",
      title: "Solo store",
      nodes: [
        { id: "client", component: "traffic.client", replicas: 1 },
        { id: "db", component: "storage.nosql", replicas: 1 },
      ],
      edges: [edge("client-db", "client", "db")],
    };

    const [finding] = findingsFor(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(resolveFix(rule, subject, design, COMPONENTS)).toEqual([
      {
        op: "setReplicas",
        nodeId: "db",
        replicas: 2,
      },
    ]);

    const repaired = applyFix(design, resolveFix(rule, subject, design, COMPONENTS));
    expect(findingsFor(rule, repaired)).toEqual([]);
  });

  it("cache.single-instance: bumps the cache node's replicas via from.replicas", () => {
    const rule = ruleFor("cache.single-instance");
    const design: Design = {
      schema: "sdc/design@1",
      id: "design-1",
      title: "Solo cache",
      nodes: [
        { id: "client", component: "traffic.client", replicas: 1 },
        { id: "cache", component: "cache.redis", replicas: 1 },
        { id: "db", component: "storage.nosql", replicas: 3 },
      ],
      edges: [edge("client-cache", "client", "cache"), edge("cache-db", "cache", "db")],
    };

    const [finding] = findingsFor(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");
    expect(subject).toEqual({ kind: "edge", id: "cache-db" });

    expect(resolveFix(rule, subject, design, COMPONENTS)).toEqual([
      {
        op: "setReplicas",
        nodeId: "cache",
        replicas: 2,
      },
    ]);

    const repaired = applyFix(design, resolveFix(rule, subject, design, COMPONENTS));
    expect(findingsFor(rule, repaired)).toEqual([]);
  });

  it("fanout.into-loaded-dependency: sets fanout to 1, the boundary past gt:1", () => {
    const rule = ruleFor("fanout.into-loaded-dependency");
    const design: Design = {
      schema: "sdc/design@1",
      id: "design-1",
      title: "Fan-out",
      nodes: [
        { id: "client", component: "traffic.client", replicas: 1 },
        { id: "api", component: "compute.app_server", replicas: 6 },
        { id: "db", component: "storage.nosql", replicas: 1 },
      ],
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    };

    const [finding] = findingsFor(rule, design, 8);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(resolveFix(rule, subject, design, COMPONENTS)).toEqual([
      {
        op: "patchEdge",
        edgeId: "api-db",
        patch: { fanout: 1 },
      },
    ]);

    const repaired = applyFix(design, resolveFix(rule, subject, design, COMPONENTS));
    expect(findingsFor(rule, repaired, 8)).toEqual([]);
  });

  it("network.cross-zone-sync-call: flips mode to async, the other enum value", () => {
    const rule = ruleFor("network.cross-zone-sync-call");
    const design: Design = {
      schema: "sdc/design@1",
      id: "design-1",
      title: "Cross-zone",
      nodes: [
        { id: "client", component: "traffic.client", replicas: 1 },
        { id: "api", component: "compute.app_server", replicas: 1 },
        { id: "downstream", component: "compute.app_server", replicas: 1 },
      ],
      edges: [edge("client-api", "client", "api"), edge("api-downstream", "api", "downstream")],
      groups: [
        { id: "zone-a", label: "Zone A", tags: ["trust_zone"], children: ["client", "api"] },
        { id: "zone-b", label: "Zone B", tags: ["trust_zone"], children: ["downstream"] },
      ],
    };

    const [finding] = findingsFor(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(resolveFix(rule, subject, design, COMPONENTS)).toEqual([
      {
        op: "patchEdge",
        edgeId: "api-downstream",
        patch: { mode: "async" },
      },
    ]);

    const repaired = applyFix(design, resolveFix(rule, subject, design, COMPONENTS));
    expect(findingsFor(rule, repaired)).toEqual([]);
  });

  it("retry.without-timeout: sets timeoutMs from the callee's own declared p99", () => {
    const rule = ruleFor("retry.without-timeout");
    const design: Design = {
      schema: "sdc/design@1",
      id: "design-1",
      title: "Retries, no timeout",
      nodes: [
        { id: "client", component: "traffic.client", replicas: 1 },
        // compute.app_server's declared serviceTimeMs.p99 is 45 — the fix
        // should read that, not any solved value, and this design never
        // saturates it at trafficFactor 0.
        { id: "api", component: "compute.app_server", replicas: 6 },
      ],
      edges: [edge("client-api", "client", "api", { retry: { attempts: 3 } })],
    };

    const [finding] = findingsFor(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(resolveFix(rule, subject, design, COMPONENTS)).toEqual([
      {
        op: "patchEdge",
        edgeId: "client-api",
        patch: { timeoutMs: 90 }, // 45 * 2.0 margin
      },
    ]);

    const repaired = applyFix(design, resolveFix(rule, subject, design, COMPONENTS));
    expect(findingsFor(rule, repaired)).toEqual([]);
  });

  it("sync.no-timeout-into-saturated: sets timeoutMs from the callee's own declared p99, not its solved (saturated) one", () => {
    const rule = ruleFor("sync.no-timeout-into-saturated");
    const design: Design = {
      schema: "sdc/design@1",
      id: "design-1",
      title: "Saturated callee",
      nodes: [
        { id: "client", component: "traffic.client", replicas: 1 },
        { id: "api", component: "compute.app_server", replicas: 6 },
        // storage.nosql's declared serviceTimeMs.p99 is 18 — the fix should
        // read that healthy number, not the elevated solved p99 this same
        // saturated node reports once traffic is turned up.
        { id: "db", component: "storage.nosql", replicas: 1 },
      ],
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    };

    const [finding] = findingsFor(rule, design, 8);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    const [subject] = finding.subjects;
    if (!subject) throw new Error("fixture: expected a subject on the finding");

    expect(resolveFix(rule, subject, design, COMPONENTS)).toEqual([
      {
        op: "patchEdge",
        edgeId: "api-db",
        patch: { timeoutMs: 36 }, // 18 * 2.0 margin
      },
    ]);

    const repaired = applyFix(design, resolveFix(rule, subject, design, COMPONENTS));
    expect(findingsFor(rule, repaired, 8)).toEqual([]);
  });

  it("throws rather than guessing when a rule declares no fix", () => {
    const rule = ruleFor("ownership.crosses-into-datastore");
    expect(() =>
      resolveFix(
        rule,
        { kind: "edge", id: "whatever" },
        {
          schema: "sdc/design@1",
          id: "design-1",
          title: "Empty",
          nodes: [],
          edges: [],
        },
        COMPONENTS,
      ),
    ).toThrow(/declares no fix/);
  });

  it("throws rather than guessing when a replicas fix names a value source not wired yet", () => {
    // docs/MILESTONE-13.md schemas three new `valueFrom.kind`s — capacity
    // inversion for two rules, a real search loop for a third — before any
    // of the three is implemented. No shipped rule declares one yet, so the
    // case is synthesized by overriding a shipped rule's `fix` rather than
    // waiting for step 1.
    const rule: Rule = {
      ...ruleFor("spof.single-instance-store"),
      fix: { field: "replicas", valueFrom: { kind: "capacityForUtilisation" } },
    };
    const design: Design = {
      schema: "sdc/design@1",
      id: "design-1",
      title: "Solo store",
      nodes: [
        { id: "client", component: "traffic.client", replicas: 1 },
        { id: "db", component: "storage.nosql", replicas: 1 },
      ],
      edges: [edge("client-db", "client", "db")],
    };

    expect(() => resolveFix(rule, { kind: "node", id: "db" }, design, COMPONENTS)).toThrow(
      /"capacityForUtilisation" value source, which resolveFix cannot build a command for yet/,
    );
  });
});

describe("resolveFixForFinding", () => {
  it("dedupes to one command when two subjects resolve to the identical fix", () => {
    // Same cache, two miss edges to two different stores — both subjects
    // satisfy cache.single-instance's `from.node` clause identically, so
    // "fix the cache" should be one command, not the same setReplicas twice.
    const rule = ruleFor("cache.single-instance");
    const design: Design = {
      schema: "sdc/design@1",
      id: "design-1",
      title: "One cache, two stores",
      nodes: [
        { id: "client", component: "traffic.client", replicas: 1 },
        { id: "cache", component: "cache.redis", replicas: 1 },
        { id: "store-a", component: "storage.nosql", replicas: 3 },
        { id: "store-b", component: "storage.nosql", replicas: 3 },
      ],
      edges: [
        edge("client-cache", "client", "cache"),
        edge("cache-a", "cache", "store-a"),
        edge("cache-b", "cache", "store-b"),
      ],
    };

    const [finding] = findingsFor(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    expect(finding.subjects).toHaveLength(2);

    expect(resolveFixForFinding(rule, finding, design, COMPONENTS)).toEqual({
      op: "setReplicas",
      nodeId: "cache",
      replicas: 2,
    });
  });

  it("batches distinct commands when a rule fires on more than one real subject", () => {
    const rule = ruleFor("spof.single-instance-store");
    const design: Design = {
      schema: "sdc/design@1",
      id: "design-1",
      title: "Two solo stores",
      nodes: [
        { id: "client", component: "traffic.client", replicas: 1 },
        { id: "db1", component: "storage.nosql", replicas: 1 },
        { id: "db2", component: "storage.nosql", replicas: 1 },
      ],
      edges: [edge("client-db1", "client", "db1"), edge("client-db2", "client", "db2")],
    };

    const [finding] = findingsFor(rule, design);
    if (!finding) throw new Error("fixture: expected the trips design to fire");
    expect(finding.subjects).toHaveLength(2);

    const command = resolveFixForFinding(rule, finding, design, COMPONENTS);
    expect(command).toEqual({
      op: "batch",
      label: rule.title,
      commands: [
        { op: "setReplicas", nodeId: "db1", replicas: 2 },
        { op: "setReplicas", nodeId: "db2", replicas: 2 },
      ],
    });

    const { design: repaired } = applyCommand(design, command);
    expect(findingsFor(rule, repaired)).toEqual([]);
  });
});
