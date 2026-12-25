import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import {
  buildComponentRegistry,
  buildRuleRegistry,
  buildScenarioRegistry,
} from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const COMPONENTS = buildComponentRegistry();
const RULES = [...buildRuleRegistry().values()];
const RULE_ID = "traffic.same-call-twice";

const WORKLOAD: WorkloadInput = {
  rps: 1000,
  requestClasses: [
    { id: "reads", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 0.7 } },
    {
      id: "writes",
      label: "Writes",
      entryNodeId: "client",
      kind: "write",
      traffic: { share: 0.3 },
    },
  ],
};

const evaluate = (design: Design, workload: WorkloadInput = WORKLOAD) => {
  const solution = solve({ design, workload, registryVersion: "test" }, { components: COMPONENTS });
  const context = buildRuleContext(design, solution, COMPONENTS, workload);
  const finding = collectFindings(RULES, context).find((each) => each.ruleId === RULE_ID);
  return { solution, edgeIds: finding?.subjects.map((subject) => subject.id).sort() ?? [] };
};

const call = (id: string, more: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: "api" },
  to: { nodeId: "ledger" },
  mode: "sync",
  fanout: 1,
  ...more,
});

const withCalls = (...calls: Edge[]): Design => ({
  title: "Calls",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 4 },
    { id: "ledger", componentId: "sql-store", replicas: 2 },
  ],
  edges: [{ ...call("entry"), from: { nodeId: "client" }, to: { nodeId: "api" } }, ...calls],
});

describe("two edges that make the same call", () => {
  it("fires where one of them has a timeout of 0, which is no timeout", () => {
    const { edgeIds } = evaluate(withCalls(call("first", { timeoutMs: 0 }), call("second")));
    expect(edgeIds).toEqual(["first", "second"]);
  });

  it("fires on a copied edge of a starter, whose target gets the call twice", () => {
    const scenario = buildScenarioRegistry().get("checkout.fan-out");
    if (!scenario) throw new Error("the corpus should hold checkout.fan-out");
    const starter = buildScenarioStarterDesign(scenario);
    const ledgerCall = starter.edges.find(
      (edge) => edge.from.nodeId === "orders" && edge.to.nodeId === "ledger",
    );
    if (!ledgerCall) throw new Error("the starter should call the ledger from orders");
    const copied = { ...starter, edges: [...starter.edges, { ...ledgerCall, id: "copy" }] };

    const before = evaluate(starter, scenario.workload);
    const after = evaluate(copied, scenario.workload);

    expect(before.edgeIds).toEqual([]);
    expect(after.edgeIds).toEqual(["copy", ledgerCall.id].sort());
    const readUtilisation = ({ solution }: typeof before) =>
      solution.nodes.ledger?.utilisation ?? 0;
    expect(readUtilisation(after) / readUtilisation(before)).toBeGreaterThan(1.9);
  });

  it("takes an edge with no list of classes as one that lists them all", () => {
    const calls = withCalls(call("one"), call("two", { carries: ["writes", "reads"] }));
    expect(evaluate(calls).edgeIds).toEqual(["one", "two"]);
  });

  it.each<[string, Partial<Edge>]>([
    ["starts at another port", { from: { nodeId: "api", port: "calls" } }],
    ["states the value that an absent setting has", { fallback: "none", networkMs: 0 }],
    ["has notes about a figure", { provenance: { fanout: { source: "measured" } } }],
  ])("still fires where one edge %s", (_case, more) => {
    expect(evaluate(withCalls(call("one"), call("two", more))).edgeIds).toEqual(["one", "two"]);
  });

  it.each<[string, Partial<Edge>]>([
    ["goes the other way", { from: { nodeId: "ledger" }, to: { nodeId: "api" } }],
    ["is async", { mode: "async" }],
    ["carries one class", { carries: ["writes"] }],
    ["has a label", { label: "refund" }],
    ["has a timeout", { timeoutMs: 200 }],
    ["has a circuit breaker", { circuitBreaker: { openShare: 0.1 } }],
    ["has a fallback", { fallback: "default-value" }],
    ["crosses a network", { networkMs: 5 }],
    ["has another fan-out", { fanout: 3 }],
  ])("stays silent where the other edge %s", (_case, more) => {
    expect(evaluate(withCalls(call("one"), call("two", more))).edgeIds).toEqual([]);
  });

  it("tells an awaited async call from one that nothing waits on", () => {
    const calls = withCalls(
      call("one", { mode: "async" }),
      call("two", { mode: "async", awaited: true }),
    );
    expect(evaluate(calls).edgeIds).toEqual([]);
  });

  it("stays silent on a split, and fires where the shares add up to more than one call", () => {
    const inShares = (trafficShare: number) =>
      evaluate(withCalls(call("one", { trafficShare }), call("two", { trafficShare }))).edgeIds;
    expect(inShares(0.5)).toEqual([]);
    expect(inShares(0.8)).toEqual(["one", "two"]);
  });

  it("fires where the shares add up to more than one call for one class only", () => {
    const trafficShare = { byRequestClass: { reads: 0.8, writes: 0.3 } };
    const calls = withCalls(call("one", { trafficShare }), call("two", { trafficShare }));

    expect(evaluate(calls).edgeIds).toEqual(["one", "two"]);
  });

  it("clears with one edge at a fan-out of 2, which puts the same load on the target", () => {
    const drawnTwice = evaluate(withCalls(call("one"), call("two"))).solution;
    const fannedOut = evaluate(withCalls(call("one", { fanout: 2 })));
    expect(fannedOut.edgeIds).toEqual([]);
    expect(fannedOut.solution.nodes.ledger?.offeredRps).toBeCloseTo(
      drawnTwice.nodes.ledger?.offeredRps ?? 0,
      6,
    );
  });
});
