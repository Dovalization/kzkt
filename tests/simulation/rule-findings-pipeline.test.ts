import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { assertNoSupersessionCycle } from "kzkt/registry/validate";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import {
  buildWorstFindingBySubject,
  collectFindings,
  compareFindings,
  evaluateRules,
} from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { Matcher, Rule } from "kzkt/registry/rule";
import type { Finding } from "kzkt/simulation/output";

const SOLVER_FINDING_IDS = ["solve.did-not-converge"];

/**
 * Rules to findings, and both lists ranked as one.
 *
 * The rules here are written inline rather than read from `registry/`. The
 * shipped corpus is step 5's subject and has its own suite; what is under test
 * is the pipeline, and a pipeline test that depends on the corpus starts
 * failing whenever someone edits a `message`.
 */

const REGISTRY = buildComponentRegistry();

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const DESIGN: Design = {
  title: "Evaluate",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 6 },
    { id: "db", componentId: "nosql-store", replicas: 1 },
  ],
  edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
};

const contextFor = (subject: Design, trafficFactor: number) => {
  const workload = buildDefaultWorkload("client");

  return buildRuleContext(
    subject,
    solve(
      { design: subject, workload, registryVersion: "test", trafficFactor },
      { components: REGISTRY },
    ),
    REGISTRY,
    workload,
  );
};

const contextAt = (trafficFactor: number) => contextFor(DESIGN, trafficFactor);

/**
 * A synchronous cycle, which is the cheapest way to make the solver say
 * something about the iteration itself.
 *
 * The disclosures — async latency, unmodelled backoff — used to serve this
 * purpose and are no longer findings at all, so a test about merging two
 * mechanisms needs a fact only the solver can produce. `db` calling back into
 * `api` truncates the latency walk and reports `solve.sync-cycle-latency-
 * truncated`, a warn.
 */
const CYCLIC: Design = {
  ...DESIGN,
  edges: [
    edge("client-api", "client", "api"),
    edge("api-db", "api", "db", { fanout: 3 }),
    edge("db-api", "db", "api"),
  ],
};

const rule = (id: string, severity: Rule["severity"], match: Matcher, rest: Partial<Rule> = {}) =>
  ({
    schema: "kzkt/rule@1",
    id,
    severity,
    title: id,
    message: `${id} fired`,
    meaning: `why ${id} fired`,
    howToFix: `what to do about ${id}`,
    match,
    ...rest,
  }) satisfies Rule;

const anyNode: Matcher = { kind: "node", where: { node: { replicas: { gte: 1 } } } };
const singleReplicaStore: Matcher = {
  kind: "all",
  of: [
    { kind: "node", where: { node: { archetype: "datastore" } } },
    { kind: "node", where: { node: { replicas: { eq: 1 } } } },
  ],
};
const syncEdge: Matcher = { kind: "edge", where: { edge: { mode: "sync" } } };
const matchesNothing: Matcher = { kind: "node", where: { node: { archetype: "stream" } } };

describe("evaluateRules", () => {
  const context = contextAt(1);

  it("emits one finding per rule, with every subject on it", () => {
    // Not one finding per subject: a row saying "3 nodes" beats the same sentence three times.
    const [finding, ...rest] = evaluateRules([rule("r", "warn", anyNode)], context);

    expect(rest).toHaveLength(0);
    expect(finding?.subjects).toEqual([
      { kind: "node", id: "client" },
      { kind: "node", id: "api" },
      { kind: "node", id: "db" },
    ]);
  });

  it("emits nothing for a rule that matches nothing", () => {
    // There is no "passed" finding. An advisory surface that lists what is fine
    // is a surface nobody reads.
    expect(evaluateRules([rule("r", "error", matchesNothing)], context)).toEqual([]);
  });

  it("carries the rule's own three levels of detail through", () => {
    const [finding] = evaluateRules([rule("r", "warn", singleReplicaStore)], context);

    expect(finding?.title).toBe("r");
    expect(finding?.message).toBe("r fired");
    expect(finding?.meaning).toBe("why r fired");
    expect(finding?.howToFix).toBe("what to do about r");
  });

  it("names subjects of both kinds when a rule matches both", () => {
    const both: Matcher = { kind: "any", of: [singleReplicaStore, syncEdge] };
    const [finding] = evaluateRules([rule("r", "warn", both)], context);

    expect(finding?.subjects).toEqual([
      { kind: "node", id: "db" },
      { kind: "edge", id: "client-api" },
      { kind: "edge", id: "api-db" },
    ]);
  });
});

describe("ranking", () => {
  const context = contextAt(1);

  it("puts errors above warnings above info", () => {
    const findings = collectFindings(
      [
        rule("c-info", "info", anyNode),
        rule("a-warn", "warn", anyNode),
        rule("b-error", "error", anyNode),
      ],
      context,
    );

    expect(findings.map((each) => each.ruleId)).toEqual(["b-error", "a-warn", "c-info"]);
  });

  it("breaks a severity tie on how much of the design is implicated", () => {
    const findings = collectFindings(
      [rule("narrow", "warn", singleReplicaStore), rule("broad", "warn", anyNode)],
      context,
    );

    expect(findings.map((each) => each.ruleId)).toEqual(["broad", "narrow"]);
  });

  it("is total, so the merge order cannot leak into the result", () => {
    const rules = [rule("a", "warn", anyNode), rule("b", "warn", anyNode)];
    const forwards = collectFindings(rules, context).map((each) => each.ruleId);
    const backwards = collectFindings([...rules].reverse(), context).map((each) => each.ruleId);

    expect(forwards).toEqual(backwards);
  });

  it("leaves a merely saturated design to the rules", () => {
    // Worth fixing, because it is the boundary in one assertion: at 8x the
    // store is well past capacity and the solver says nothing at all. That a
    // design is bad is not a fact about the solve — solveFindings reports how
    // the iteration went, and this iteration went fine.
    expect(contextAt(8).solution.findings).toEqual([]);
  });

  it("interleaves solver findings with rule findings by severity", () => {
    // Both lists reach one surface through one comparator. The solver's are
    // concatenated FIRST in the merge, so a rule finding coming out ahead of a
    // solver one is the evidence they are ranked rather than appended. Both are
    // errors here, so the tie falls to insertion order — which is the rule
    // list, appended second.
    const loaded = contextFor(CYCLIC, 1);
    const findings = collectFindings([rule("a-error", "error", anyNode)], loaded);

    expect(findings.map((each) => each.ruleId)).toEqual([
      "a-error",
      "solve.sync-cycle-latency-unbounded",
    ]);
  });
});

describe("the issue of a wait cycle", () => {
  it("names the nodes of the cycle, and not a node that waits on it", () => {
    const cycle = contextFor(CYCLIC, 1).solution.findings.find(
      (each) => each.ruleId === "solve.sync-cycle-latency-unbounded",
    );

    expect(cycle?.subjects.map((subject) => subject.id).sort()).toEqual(["api", "db"]);
  });
});

describe("supersededBy", () => {
  const context = contextAt(1);

  it("drops a finding when the rule it defers to also fired", () => {
    const findings = collectFindings(
      [
        rule("detail", "warn", anyNode, { supersededBy: ["headline"] }),
        rule("headline", "error", anyNode),
      ],
      context,
    );

    expect(findings.map((each) => each.ruleId)).toEqual(["headline"]);
  });

  it("drops only the places that the rule it defers to is about", () => {
    const stores: Matcher = { kind: "node", where: { node: { archetype: ["datastore"] } } };

    const findings = collectFindings(
      [
        rule("detail", "warn", anyNode, { supersededBy: ["headline"] }),
        rule("headline", "error", stores),
      ],
      context,
    );

    const detail = findings.find((each) => each.ruleId === "detail");
    expect(detail?.subjects.map((subject) => subject.id)).toEqual(["client", "api"]);
  });

  it("counts an issue on an edge for the node that the edge calls", () => {
    const callsToStores: Matcher = {
      kind: "edge",
      where: { edge: { to: { node: { archetype: ["datastore"] } } } },
    };

    const findings = collectFindings(
      [
        rule("detail", "warn", anyNode, { supersededBy: ["headline"] }),
        rule("headline", "error", callsToStores),
      ],
      context,
    );

    const detail = findings.find((each) => each.ruleId === "detail");
    expect(detail?.subjects.map((subject) => subject.id)).toEqual(["client", "api"]);
  });

  it("keeps it when the rule it defers to did not fire", () => {
    const findings = collectFindings(
      [
        rule("detail", "warn", anyNode, { supersededBy: ["headline"] }),
        rule("headline", "error", matchesNothing),
      ],
      context,
    );

    expect(findings.map((each) => each.ruleId)).toEqual(["detail"]);
  });

  it("lets a rule defer to a solver finding", () => {
    // Cross-mechanism, and load-bearing rather than incidental: the shipped
    // `retry.storm` rule reproduces its old settled-only guard entirely
    // through this, by deferring to the three outcomes that mean "not settled".
    // A latency claim is worth nothing when the latency it reads never settled,
    // so this one stands down the same way.
    const loaded = contextFor(CYCLIC, 1);

    const latencyClaim = rule("latency.slow", "warn", anyNode, {
      supersededBy: ["solve.sync-cycle-latency-unbounded"],
    });

    expect(loaded.solution.findings.map((each) => each.ruleId)).toContain(
      "solve.sync-cycle-latency-unbounded",
    );
    expect(collectFindings([latencyClaim], loaded).map((each) => each.ruleId)).not.toContain(
      "latency.slow",
    );
  });

  it("suppresses on what fired, not on what survived", () => {
    // A chain of three: `first` defers to `middle`, `middle` defers to `last`.
    // `middle` is dropped, and `first` still stands down — because `middle` did
    // match, so first's reason for deferring holds. Single pass, no fixed
    // point, and a cycle cannot silence everything.
    const findings = collectFindings(
      [
        rule("first", "warn", anyNode, { supersededBy: ["middle"] }),
        rule("middle", "warn", anyNode, { supersededBy: ["last"] }),
        rule("last", "warn", anyNode),
      ],
      context,
    );

    expect(findings.map((each) => each.ruleId)).toEqual(["last"]);
  });

  it("would silence both ends of a mutual deferral, which is why the loader rejects one", () => {
    // Single-pass buys termination, not cycle-safety: two rules each saying
    // "the other one covers it" suppress each other, and the problem they were
    // both written to report goes unreported. Nothing appears and nothing
    // complains — the failure code-style.md calls the harder one to notice.
    //
    // Fixed here as the reason `assertNoSupersessionCycle` exists, and rejected where
    // rules enter the process rather than papered over in the evaluator.
    const mutual = [
      rule("left", "warn", anyNode, { supersededBy: ["right"] }),
      rule("right", "warn", anyNode, { supersededBy: ["left"] }),
    ];

    expect(collectFindings(mutual, context)).toEqual([]);
    expect(() => assertNoSupersessionCycle(mutual, SOLVER_FINDING_IDS, "registry/rules")).toThrow(
      /leads back to it/,
    );
  });

  it("accepts a deferral to a rule, and to a finding of the solver", () => {
    expect(() =>
      assertNoSupersessionCycle(
        [
          rule("r", "warn", anyNode, { supersededBy: ["retry.storm", "solve.did-not-converge"] }),
          rule("retry.storm", "error", anyNode),
        ],
        SOLVER_FINDING_IDS,
        "registry/rules",
      ),
    ).not.toThrow();
  });

  it("rejects a deferral to a name that is neither, naming the rule and the name", () => {
    expect(() =>
      assertNoSupersessionCycle(
        [rule("r", "warn", anyNode, { supersededBy: ["retry.strom"] })],
        SOLVER_FINDING_IDS,
        "registry/rules",
      ),
    ).toThrow(/"r" is superseded by "retry.strom", which is neither a rule nor an issue/);
  });

  it("resolves every deferral in the shipped corpus", () => {
    expect(() => buildRuleRegistry()).not.toThrow();
  });

  it("catches a longer cycle, not just a mutual pair", () => {
    expect(() =>
      assertNoSupersessionCycle(
        [
          rule("a", "warn", anyNode, { supersededBy: ["b"] }),
          rule("b", "warn", anyNode, { supersededBy: ["c"] }),
          rule("c", "warn", anyNode, { supersededBy: ["a"] }),
        ],
        SOLVER_FINDING_IDS,
        "registry/rules",
      ),
    ).toThrow(/leads back to it/);
  });

  it("allows a chain that does not close", () => {
    expect(() =>
      assertNoSupersessionCycle(
        [
          rule("a", "warn", anyNode, { supersededBy: ["b"] }),
          rule("b", "warn", anyNode, { supersededBy: ["c"] }),
          rule("c", "warn", anyNode),
        ],
        SOLVER_FINDING_IDS,
        "registry/rules",
      ),
    ).not.toThrow();
  });
});

/**
 * The reduction the board depends on: one chip per edge, and it must be the
 * same finding the panel puts at the top of the list for that edge.
 *
 * Findings are built here rather than solved for, because what is under test is
 * the reduction over an ALREADY-RANKED list — feeding it a real solve would
 * test `byRank` a second time and say nothing about this.
 */
describe("buildWorstFindingBySubject", () => {
  const finding = (ruleId: string, severity: Rule["severity"], edges: string[]): Finding => ({
    ruleId,
    severity,
    subjects: edges.map((id) => ({ kind: "edge", id })),
    title: ruleId,
    message: `${ruleId} fired`,
    meaning: `why ${ruleId} fired`,
    howToFix: `what to do about ${ruleId}`,
  });

  it("keeps the first finding naming an edge, not the last", () => {
    const byEdge = buildWorstFindingBySubject(
      [finding("worst", "error", ["a"]), finding("milder", "warn", ["a"])],
      "edge",
    );

    expect(byEdge.get("a")?.ruleId).toBe("worst");
  });

  it("puts one finding on every edge it names", () => {
    const byEdge = buildWorstFindingBySubject([finding("broad", "warn", ["a", "b", "c"])], "edge");

    expect([...byEdge.keys()].sort()).toEqual(["a", "b", "c"]);
  });

  it("ignores the nodes a finding names", () => {
    const mixed: Finding = {
      ...finding("mixed", "error", ["a"]),
      subjects: [
        { kind: "node", id: "api" },
        { kind: "edge", id: "a" },
      ],
    };

    expect([...buildWorstFindingBySubject([mixed], "edge").keys()]).toEqual(["a"]);
  });

  it("agrees with the panel's own order", () => {
    // The board and the panel read one ranked list. If this ever disagreed, an
    // edge would carry a chip for a finding the sidebar ranked below another
    // one about the same edge — two rankings, and nobody would know.
    const ranked = collectFindings(
      [
        rule("edge.mild", "info", syncEdge),
        rule("edge.bad", "error", syncEdge),
        rule("edge.middling", "warn", syncEdge),
      ],
      contextAt(1),
    );
    const byEdge = buildWorstFindingBySubject(ranked, "edge");
    expect(byEdge.size).toBeGreaterThan(0);

    byEdge.forEach((worst, edgeId) => {
      const first = ranked.find((each) =>
        each.subjects.some((subject) => subject.kind === "edge" && subject.id === edgeId),
      );
      expect(worst).toBe(first);
    });
  });
});

/**
 * Phase 12's fix preview needs this: not "does the exact subject set
 * survive" but "did this rule's claim stop or start being true" — by
 * `ruleId`, the same unit `evaluateRules` itself produces one finding per.
 */
describe("compareFindings", () => {
  const finding = (ruleId: string, edges: string[] = ["a"]): Finding => ({
    ruleId,
    severity: "warn",
    subjects: edges.map((id) => ({ kind: "edge", id })),
    title: ruleId,
    message: `${ruleId} fired`,
    meaning: `why ${ruleId} fired`,
    howToFix: `what to do about ${ruleId}`,
  });

  it("names a finding cleared when its ruleId is gone after", () => {
    const result = compareFindings([finding("gone")], []);
    expect(result.cleared.map((each) => each.ruleId)).toEqual(["gone"]);
    expect(result.appeared).toEqual([]);
  });

  it("names a finding appeared when its ruleId is new after", () => {
    const result = compareFindings([], [finding("new")]);
    expect(result.appeared.map((each) => each.ruleId)).toEqual(["new"]);
    expect(result.cleared).toEqual([]);
  });

  it("names neither when a ruleId's subject set merely shrank", () => {
    // The claim is the rule, not the exact subject list — a rule still firing
    // for one of its two original subjects has neither cleared nor appeared.
    const result = compareFindings(
      [finding("still-here", ["a", "b"])],
      [finding("still-here", ["a"])],
    );
    expect(result.cleared).toEqual([]);
    expect(result.appeared).toEqual([]);
  });

  it("names neither when nothing changed", () => {
    const result = compareFindings([finding("same")], [finding("same")]);
    expect(result.cleared).toEqual([]);
    expect(result.appeared).toEqual([]);
  });
});
