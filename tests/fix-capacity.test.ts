import { applyCommand } from "kzkt/design/commands";
import { FixUnreachable, resolveFixForFinding } from "kzkt/design/fix";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import {
  buildComponentRegistry,
  buildRuleRegistry,
  buildScenarioRegistry,
} from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { evaluateRules } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { Finding, SolveInput } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * "Preview fix" on a rule that adds capacity either gives a size that clears the finding, or says
 * why no size does. A throw of any other kind leaves the dialog on "Working out the fix…".
 */

const COMPONENTS = buildComponentRegistry();
const RULES = buildRuleRegistry();
const BREAKER = { errorRateThreshold: 0.5, openMs: 5000 };

const ruleFor = (ruleId: string) => {
  const rule = RULES.find((candidate) => candidate.id === ruleId);
  if (!rule) throw new Error(`fixture: no shipped rule named "${ruleId}"`);
  return rule;
};

const node = (id: string, componentId: string, rest: Partial<NodeInstance> = {}): NodeInstance => ({
  id,
  componentId,
  replicas: 1,
  ...rest,
});

const edge = (from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id: `${from}-${to}`,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const designOf = (nodes: NodeInstance[], edges: Edge[]): Design => ({
  title: "Capacity",
  nodes: [node("client", "client"), ...nodes],
  edges,
});

interface Loaded {
  design: Design;
  trafficFactor: number;
  workload?: WorkloadInput;
}

const findingOf = (ruleId: string, loaded: Loaded) => {
  const workload = loaded.workload ?? buildDefaultWorkload("client");
  const input: SolveInput = {
    design: loaded.design,
    workload,
    registryVersion: "test",
    trafficFactor: loaded.trafficFactor,
  };
  const solution = solve(input, { components: COMPONENTS });
  const context = buildRuleContext(loaded.design, solution, COMPONENTS, workload);
  const [finding] = evaluateRules([ruleFor(ruleId)], context);
  return { finding, input, solution };
};

const resolveOn = (ruleId: string, loaded: Loaded): Command => {
  const { finding, input, solution } = findingOf(ruleId, loaded);
  if (!finding) throw new Error(`fixture: expected ${ruleId} to fire`);
  return resolveFixForFinding(ruleFor(ruleId), finding, loaded.design, COMPONENTS, solution, input);
};

const findingAfter = (ruleId: string, loaded: Loaded, command: Command): Finding | undefined =>
  findingOf(ruleId, { ...loaded, design: applyCommand(loaded.design, command).design }).finding;

const reasonFor = (ruleId: string, loaded: Loaded) => {
  try {
    resolveOn(ruleId, loaded);
  } catch (error) {
    if (error instanceof FixUnreachable) return { reason: error.reason, subject: error.subject };
    throw error;
  }
  throw new Error("fixture: expected no fix within reach");
};

const RULE = "circuit-breaker.would-be-tripping";

describe("a size that clears the breaker's finding", () => {
  const callOf = (rest: Partial<Edge>): Loaded => ({
    design: designOf(
      [node("api", "app-server")],
      [edge("client", "api", { timeoutMs: 40, circuitBreaker: BREAKER, ...rest })],
    ),
    trafficFactor: 4,
  });

  it.each([
    ["a call that retries", callOf({ retry: { attempts: 3 } })],
    [
      "a timeout set for each request class",
      callOf({ timeoutMs: { byRequestClass: { default: 40 } } }),
    ],
    [
      "a target that waits on a call of its own",
      {
        design: designOf(
          [node("api", "app-server"), node("db", "keyvalue-store", { replicas: 2 })],
          [edge("client", "api", { timeoutMs: 80, circuitBreaker: BREAKER }), edge("api", "db")],
        ),
        trafficFactor: 4,
      },
    ],
  ])("%s", (_name, loaded) => {
    expect(findingAfter(RULE, loaded, resolveOn(RULE, loaded))).toBeUndefined();
  });

  it("clears where a second caller of the same node retries", () => {
    const loaded: Loaded = {
      design: designOf(
        [
          node("a", "app-server", { replicas: 12 }),
          node("b", "app-server", { replicas: 12 }),
          node("api", "app-server"),
        ],
        [
          edge("client", "a"),
          edge("client", "b", { trafficShare: 0.4 }),
          edge("a", "api", { retry: { attempts: 3 } }),
          edge("b", "api", { timeoutMs: 40, circuitBreaker: BREAKER }),
        ],
      ),
      trafficFactor: 10,
      workload: { ...buildDefaultWorkload("client"), rps: 1000 },
    };

    expect(findingAfter(RULE, loaded, resolveOn(RULE, loaded))).toBeUndefined();
  });
});

describe("why no size clears it", () => {
  it("says that the timeout is too short where the hop uses most of it, and offers no smaller fleet", () => {
    const scenario = buildScenarioRegistry().get("region.split");
    if (!scenario) throw new Error("the corpus should carry `region.split`");
    const starter = buildScenarioStarterDesign(scenario);
    const edges = starter.edges.map((each) =>
      each.id === "api-ledger" ? { ...each, timeoutMs: 40, circuitBreaker: BREAKER } : each,
    );

    expect(
      reasonFor(RULE, {
        design: { ...starter, edges },
        trafficFactor: 1,
        workload: scenario.workload,
      }),
    ).toEqual({ reason: "timeoutTooShort", subject: { kind: "edge", id: "api-ledger" } });
  });

  it("says that a provider runs the node", () => {
    const design = designOf(
      [node("provider", "external-api")],
      [edge("client", "provider", { timeoutMs: 300, circuitBreaker: BREAKER })],
    );

    expect(reasonFor(RULE, { design, trafficFactor: 1 }).reason).toBe("fixedReplicas");
  });

  it("says that a retried node still fails with capacity to spare, where what it calls is full", () => {
    const design = designOf(
      [node("api", "app-server"), node("db", "sql-store")],
      [edge("client", "api", { mode: "async", retry: { attempts: 3 } }), edge("api", "db")],
    );
    const workload = { ...buildDefaultWorkload("client"), rps: 12_000 };

    expect(reasonFor("retry.storm", { design, trafficFactor: 1, workload }).reason).toBe(
      "failsWithCapacity",
    );
  });
});

describe("a store with a hot shard behind a caller that retries", () => {
  it("gets a size that clears, though more capacity lets more calls through", () => {
    const loaded: Loaded = {
      design: designOf(
        [
          node("a", "app-server", { replicas: 12 }),
          node("b", "app-server", { replicas: 12 }),
          node("db", "nosql-store", { replicas: 4, params: { keySkew: 0.5 } }),
        ],
        [
          edge("client", "a"),
          edge("client", "b", { trafficShare: 0.4 }),
          edge("a", "db", { retry: { attempts: 3 } }),
          edge("b", "db", { fanout: 5 }),
        ],
      ),
      trafficFactor: 10,
      workload: { ...buildDefaultWorkload("client"), rps: 1000 },
    };
    const hotShard = "datastore.hot-shard";

    expect(findingAfter(hotShard, loaded, resolveOn(hotShard, loaded))).toBeUndefined();
  });
});

describe("one finding about two callers of one node", () => {
  it("sets one size, the larger of the two", () => {
    const design = designOf(
      [
        node("a", "app-server", { replicas: 12 }),
        node("b", "app-server", { replicas: 12 }),
        node("api", "app-server"),
      ],
      [
        edge("client", "a"),
        edge("client", "b", { trafficShare: 0.4 }),
        edge("b", "api", { retry: { attempts: 3 }, timeoutMs: 40 }),
        edge("a", "api", { retry: { attempts: 3 } }),
      ],
    );
    const workload = { ...buildDefaultWorkload("client"), rps: 1000 };
    const loaded = { design, trafficFactor: 10, workload };

    const command = resolveOn("retry.storm", loaded);

    expect(command).toEqual({ op: "setReplicas", nodeId: "api", replicas: 5 });
    expect(findingAfter("retry.storm", loaded, command)).toBeUndefined();
  });
});
